/**
 * Real-time On-Device WebAssembly Streaming TTS Engine (mesm-tts)
 *
 * Uses a dedicated Web Worker (/mesm-tts/tts-worker.mjs) + 24 kHz AudioWorklet
 * (/mesm-tts/v2/player-worklet.js) with CacheStorage persistence for voice models.
 * Runs 100% locally in the browser with zero server inference.
 */

import {
  getMesmVoiceById,
  MESM_VOICES,
  type MesmVoiceId,
  type MesmVoiceSpec,
} from './voiceSettings';

const CACHE_NAME = 'truespend-mesm-tts-v1';

export type MesmEnginePhase =
  | 'idle'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'synthesizing'
  | 'speaking'
  | 'error';

export interface MesmEngineStatus {
  phase: MesmEnginePhase;
  voiceId: MesmVoiceId | null;
  loadedVoiceId: MesmVoiceId | null;
  progressText: string | null;
  lastLoadMs: number | null;
  lastFirstAudioMs: number | null;
  lastSynthMs: number | null;
  lastAudioSeconds: number | null;
  memoryMb: number | null;
  error: string | null;
}

export interface MesmSpeakOptions {
  voiceId?: MesmVoiceId;
  speed?: number;
  requireUnlockedAudio?: boolean;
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

interface WorkerOutMessage {
  op: 'loaded' | 'chunk' | 'skipped' | 'done' | 'error';
  id?: number;
  build?: string;
  int8?: boolean;
  load_ms?: number;
  samples?: Float32Array;
  pcm?: Int16Array;
  peaks?: Float32Array;
  audio_s?: number;
  synth_ms?: number;
  g2p_ms?: number;
  first_ms?: number;
  total_ms?: number;
  memory_mb?: number;
  sentence?: string;
  message?: string;
}

function isValidPdnHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 16 &&
    bytes[0] === 0x50 && // P
    bytes[1] === 0x44 && // D
    bytes[2] === 0x4e && // N
    bytes[3] === 0x31 // 1
  );
}

class MesmTtsController {
  private worker: Worker | null = null;
  private loadedVoiceId: MesmVoiceId | null = null;
  private loadingPromise: Promise<void> | null = null;
  private loadingVoiceId: MesmVoiceId | null = null;

  private audioCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private gainNode: GainNode | null = null;
  private playerReadyPromise: Promise<void> | null = null;

  private activeSpeakId = 0;
  private currentCallbacks: {
    voiceId: MesmVoiceId;
    started: boolean;
    workerDone: boolean;
    receivedChunks: number;
    firstAudioMs: number;
    synthMs: number;
    audioSeconds: number;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (err: unknown) => void;
    onMetrics?: MesmSpeakOptions['onMetrics'];
  } | null = null;

  private gestureListenersBound = false;
  private listeners = new Set<(status: MesmEngineStatus) => void>();
  private status: MesmEngineStatus = {
    phase: 'idle',
    voiceId: null,
    loadedVoiceId: null,
    progressText: null,
    lastLoadMs: null,
    lastFirstAudioMs: null,
    lastSynthMs: null,
    lastAudioSeconds: null,
    memoryMb: null,
    error: null,
  };

  constructor() {
    this.bindGestureUnlock();
  }

  private bindGestureUnlock(): void {
    if (typeof window === 'undefined' || this.gestureListenersBound) return;
    this.gestureListenersBound = true;
    const unlock = () => {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  public getStatus(): MesmEngineStatus {
    return { ...this.status };
  }

  public subscribe(listener: (status: MesmEngineStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitStatus(patch: Partial<MesmEngineStatus>): void {
    this.status = { ...this.status, ...patch };
    const snapshot = this.getStatus();
    this.listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch {
        // ignore subscriber errors
      }
    });
  }

  public isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof Worker !== 'undefined' &&
      typeof WebAssembly !== 'undefined' &&
      typeof AudioContext !== 'undefined' &&
      typeof AudioWorkletNode !== 'undefined'
    );
  }

  public isAudioUnlocked(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.audioCtx && this.audioCtx.state === 'running') return true;
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } })
      .userActivation;
    return Boolean(ua?.hasBeenActive);
  }

  private async resumeContextSafely(ctx: AudioContext): Promise<void> {
    if (ctx.state !== 'suspended') return;
    await Promise.race([
      ctx.resume().catch(() => {}),
      new Promise<void>((resolve) => window.setTimeout(resolve, 150)),
    ]);
  }

  private async ensurePlayer(): Promise<AudioWorkletNode> {
    if (!this.isSupported()) {
      throw new Error('Browser does not support WebAssembly AudioWorklet playback.');
    }

    if (this.workletNode && this.audioCtx && this.audioCtx.state !== 'closed') {
      await this.resumeContextSafely(this.audioCtx);
      return this.workletNode;
    }

    if (!this.playerReadyPromise) {
      this.playerReadyPromise = (async () => {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx({ sampleRate: 24000, latencyHint: 'interactive' });
        this.audioCtx = ctx;

        await this.resumeContextSafely(ctx);

        await ctx.audioWorklet.addModule('/mesm-tts/v2/player-worklet.js');
        const node = new AudioWorkletNode(ctx, 'stream-player', { outputChannelCount: [1] });
        const gain = ctx.createGain();
        gain.gain.value = 1;
        node.connect(gain);
        gain.connect(ctx.destination);

        node.port.onmessage = (e: MessageEvent<{ started?: boolean; finished?: boolean }>) => {
          const cb = this.currentCallbacks;
          if (!cb) return;
          if (e.data?.started && !cb.started) {
            cb.started = true;
            this.emitStatus({ phase: 'speaking', progressText: null });
            cb.onStart?.();
          }
          if (e.data?.finished) {
            const finishedCb = this.currentCallbacks;
            this.currentCallbacks = null;
            this.emitStatus({ phase: 'ready', progressText: null });
            finishedCb?.onEnd?.();
          }
        };

        this.workletNode = node;
        this.gainNode = gain;
      })().catch((err) => {
        this.playerReadyPromise = null;
        throw err;
      });
    }

    await this.playerReadyPromise;
    if (!this.workletNode) {
      throw new Error('AudioWorklet player failed to initialize.');
    }
    return this.workletNode;
  }

  private async readVoiceBytes(
    voice: MesmVoiceSpec,
    onStage?: (msg: string) => void,
  ): Promise<Uint8Array> {
    const cacheKey = new URL(voice.localPath, window.location.origin).href;

    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(cacheKey);
        if (cached) {
          const bytes = new Uint8Array(await cached.arrayBuffer());
          if (isValidPdnHeader(bytes)) {
            return bytes;
          }
          await cache.delete(cacheKey);
        }
      } catch {
        // Cache API unavailable or blocked; proceed with network fetch
      }
    }

    // 1. Try same-origin static bundle (/mesm-tts/...) first (Heart + Edwin are bundled locally)
    try {
      const localRes = await fetch(voice.localPath, { cache: 'force-cache' });
      const contentType = localRes.headers.get('content-type') || '';
      if (localRes.ok && !contentType.includes('text/html')) {
        const buf = await localRes.arrayBuffer();
        const bytes = new Uint8Array(buf);
        if (isValidPdnHeader(bytes)) {
          await this.storeInCache(cacheKey, buf);
          return bytes;
        }
      }
    } catch {
      // Ignore and try remote CDN
    }

    // 2. Fetch on-demand from Hugging Face CDN (CORS enabled) and cache permanently in CacheStorage
    onStage?.(`Downloading ${voice.name} (${(voice.bytes / 1_000_000).toFixed(1)} MB)…`);
    const remoteRes = await fetch(voice.remoteUrl, { mode: 'cors' });
    if (!remoteRes.ok) {
      throw new Error(`Failed to fetch ${voice.name} voice model (HTTP ${remoteRes.status})`);
    }
    const buf = await remoteRes.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!isValidPdnHeader(bytes)) {
      throw new Error(`Invalid voice model payload received for ${voice.name}.`);
    }
    await this.storeInCache(cacheKey, buf);
    return bytes;
  }

  private async storeInCache(cacheKey: string, buffer: ArrayBuffer): Promise<void> {
    if (typeof caches === 'undefined') return;
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(
        cacheKey,
        new Response(buffer.slice(0), {
          headers: {
            'Content-Type': 'application/octet-stream',
            'Cache-Control': 'public, max-age=31536000',
          },
        }),
      );
    } catch {
      // Ignore quota/private-mode cache failures
    }
  }

  public async getCachedVoiceIds(): Promise<MesmVoiceId[]> {
    const cachedIds = new Set<MesmVoiceId>(
      MESM_VOICES.filter((v) => v.bundledLocally).map((v) => v.id),
    );
    if (typeof window === 'undefined' || typeof caches === 'undefined') {
      return Array.from(cachedIds);
    }
    try {
      const cache = await caches.open(CACHE_NAME);
      for (const v of MESM_VOICES) {
        const key = new URL(v.localPath, window.location.origin).href;
        const match = await cache.match(key);
        if (match) cachedIds.add(v.id);
      }
    } catch {
      // ignore
    }
    return Array.from(cachedIds);
  }

  public async preloadVoice(voiceId: MesmVoiceId): Promise<void> {
    const voice = getMesmVoiceById(voiceId);
    this.emitStatus({
      phase: 'downloading',
      voiceId: voice.id,
      progressText: `Caching ${voice.name} locally…`,
      error: null,
    });
    await this.readVoiceBytes(voice, (msg) =>
      this.emitStatus({ phase: 'downloading', voiceId: voice.id, progressText: msg }),
    );
    this.emitStatus({
      phase: this.loadedVoiceId === voice.id ? 'ready' : 'idle',
      progressText: null,
    });
  }

  public async ensureVoiceLoaded(voiceId: MesmVoiceId, initialText = ''): Promise<void> {
    if (!this.isSupported()) {
      throw new Error('Browser does not support WebAssembly Web Workers.');
    }
    const voice = getMesmVoiceById(voiceId);

    if (this.loadedVoiceId === voice.id && this.worker) {
      return;
    }

    if (this.loadingPromise && this.loadingVoiceId === voice.id) {
      return this.loadingPromise;
    }

    this.loadingVoiceId = voice.id;
    const runLoad = async () => {
      if (this.workletNode) {
        try {
          this.workletNode.port.postMessage({ reset: true });
        } catch {
          // ignore
        }
      }
      if (this.worker) {
        try {
          this.worker.postMessage({ op: 'stop' });
          this.worker.terminate();
        } catch {
          // ignore
        }
        this.worker = null;
        this.loadedVoiceId = null;
      }

      this.emitStatus({
        phase: 'loading',
        voiceId: voice.id,
        progressText: voice.bundledLocally
          ? `Initializing ${voice.name} WASM…`
          : `Preparing ${voice.name}…`,
        error: null,
      });

      const bytes = await this.readVoiceBytes(voice, (msg) =>
        this.emitStatus({
          phase: 'downloading',
          voiceId: voice.id,
          progressText: msg,
        }),
      );

      this.emitStatus({
        phase: 'loading',
        voiceId: voice.id,
        progressText: `Warming ${voice.name} voice engine…`,
      });

      const worker = new Worker('/mesm-tts/tts-worker.mjs', { type: 'module' });
      this.worker = worker;

      await new Promise<void>((resolve, reject) => {
        const timeoutId = window.setTimeout(() => {
          reject(new Error(`Timed out loading ${voice.name} voice engine.`));
        }, 45_000);

        worker.onerror = (ev) => {
          window.clearTimeout(timeoutId);
          reject(new Error(ev?.message || `Failed to load ${voice.name} worker.`));
        };

        worker.onmessage = (ev: MessageEvent<WorkerOutMessage>) => {
          const msg = ev.data;
          if (msg.op === 'loaded') {
            window.clearTimeout(timeoutId);
            this.loadedVoiceId = voice.id;
            this.emitStatus({
              phase: 'ready',
              voiceId: voice.id,
              loadedVoiceId: voice.id,
              lastLoadMs: msg.load_ms ?? null,
              progressText: null,
              error: null,
            });
            resolve();
          } else if (msg.op === 'error') {
            window.clearTimeout(timeoutId);
            reject(new Error(msg.message || `Failed to initialize ${voice.name}.`));
          }
        };

        const loadPayload = {
          op: 'load',
          kind: voice.kind,
          model: bytes,
          join: voice.join,
          gainDb: voice.gainDb,
          text: initialText,
        };
        worker.postMessage(loadPayload, [bytes.buffer]);
      });

      worker.onmessage = (ev: MessageEvent<WorkerOutMessage>) => {
        this.handleWorkerMessage(ev.data);
      };
      worker.onerror = (ev) => {
        const cb = this.currentCallbacks;
        this.currentCallbacks = null;
        this.emitStatus({
          phase: 'error',
          error: ev?.message || 'Speech worker encountered an error.',
          progressText: null,
        });
        cb?.onError?.(new Error(ev?.message || 'Speech worker error'));
      };
    };

    this.loadingPromise = runLoad()
      .catch((err) => {
        this.loadedVoiceId = null;
        this.emitStatus({
          phase: 'error',
          error: err instanceof Error ? err.message : String(err),
          progressText: null,
        });
        throw err;
      })
      .finally(() => {
        if (this.loadingVoiceId === voice.id) {
          this.loadingPromise = null;
        }
      });

    return this.loadingPromise;
  }

  private handleWorkerMessage(msg: WorkerOutMessage): void {
    const cb = this.currentCallbacks;
    if (!cb || msg.id !== this.activeSpeakId) return;

    if (msg.op === 'chunk') {
      if (msg.samples && msg.samples.length > 0 && this.workletNode) {
        cb.receivedChunks += 1;
        this.workletNode.port.postMessage({ samples: msg.samples }, [msg.samples.buffer]);
      }
      return;
    }

    if (msg.op === 'done') {
      cb.workerDone = true;
      cb.firstAudioMs = msg.first_ms ?? 0;
      cb.synthMs = msg.synth_ms ?? 0;
      cb.audioSeconds = msg.audio_s ?? 0;

      this.emitStatus({
        lastFirstAudioMs: msg.first_ms ?? null,
        lastSynthMs: msg.synth_ms ?? null,
        lastAudioSeconds: msg.audio_s ?? null,
        memoryMb: msg.memory_mb ?? null,
      });

      cb.onMetrics?.({
        audioSeconds: cb.audioSeconds,
        firstAudioMs: cb.firstAudioMs,
        synthMs: cb.synthMs,
        voiceId: cb.voiceId,
      });

      if (this.workletNode && cb.receivedChunks > 0) {
        this.workletNode.port.postMessage({ end: true });
      } else {
        this.currentCallbacks = null;
        this.emitStatus({ phase: 'ready', progressText: null });
        cb.onEnd?.();
      }
      return;
    }

    if (msg.op === 'error') {
      this.currentCallbacks = null;
      this.emitStatus({
        phase: 'error',
        error: msg.message || 'Voice synthesis failed.',
        progressText: null,
      });
      cb.onError?.(new Error(msg.message || 'Voice synthesis failed.'));
    }
  }

  public async warmUp(voiceId: MesmVoiceId): Promise<void> {
    try {
      await this.ensureVoiceLoaded(voiceId);
    } catch {
      // Warmup failures are non-fatal
    }
  }

  public stop(): void {
    this.activeSpeakId += 1;
    const cb = this.currentCallbacks;
    this.currentCallbacks = null;

    if (this.worker) {
      try {
        this.worker.postMessage({ op: 'stop' });
      } catch {
        // ignore
      }
    }

    if (this.workletNode) {
      try {
        this.workletNode.port.postMessage({ reset: true });
      } catch {
        // ignore
      }
    }

    if (this.loadedVoiceId) {
      this.emitStatus({ phase: 'ready', progressText: null });
    }

    if (cb) {
      cb.onEnd?.();
    }
  }

  public async speak(text: string, options?: MesmSpeakOptions): Promise<() => void> {
    const voice = getMesmVoiceById(options?.voiceId);
    const speed = options?.speed ?? 1.05;

    if (!this.isSupported()) {
      const err = new Error('WebAssembly AudioWorklet not supported');
      queueMicrotask(() => options?.onError?.(err));
      return () => {};
    }

    if (options?.requireUnlockedAudio && !this.isAudioUnlocked()) {
      const autoplayErr = Object.assign(new Error('AudioContext awaits user gesture'), {
        code: 'AUTOPLAY_LOCKED',
      });
      queueMicrotask(() => options?.onError?.(autoplayErr));
      return () => {};
    }

    // Cancel any previous utterance cleanly first
    this.stop();
    const mySpeakId = ++this.activeSpeakId;

    try {
      // Unlock/initialize AudioWorklet inside user gesture whenever available
      const playerPromise = this.ensurePlayer();
      const loadPromise = this.ensureVoiceLoaded(voice.id, text);
      await Promise.all([playerPromise, loadPromise]);

      if (mySpeakId !== this.activeSpeakId) {
        return () => {};
      }

      if (this.audioCtx) {
        await this.resumeContextSafely(this.audioCtx);
      }

      if (options?.requireUnlockedAudio && this.audioCtx?.state !== 'running') {
        const autoplayErr = Object.assign(new Error('AudioContext suspended before gesture'), {
          code: 'AUTOPLAY_LOCKED',
        });
        options?.onError?.(autoplayErr);
        return () => {};
      }

      if (this.gainNode) {
        this.gainNode.gain.value = 1;
      }

      this.workletNode?.port.postMessage({ reset: true });

      this.currentCallbacks = {
        voiceId: voice.id,
        started: false,
        workerDone: false,
        receivedChunks: 0,
        firstAudioMs: 0,
        synthMs: 0,
        audioSeconds: 0,
        onStart: options?.onStart,
        onEnd: options?.onEnd,
        onError: options?.onError,
        onMetrics: options?.onMetrics,
      };

      this.emitStatus({
        phase: 'synthesizing',
        voiceId: voice.id,
        progressText: null,
        error: null,
      });

      this.worker?.postMessage({
        op: 'speak',
        id: mySpeakId,
        text,
        speed,
      });
    } catch (err) {
      if (mySpeakId === this.activeSpeakId) {
        this.currentCallbacks = null;
        this.emitStatus({
          phase: 'error',
          error: err instanceof Error ? err.message : String(err),
          progressText: null,
        });
        options?.onError?.(err);
      }
    }

    return () => {
      if (this.activeSpeakId === mySpeakId) {
        this.stop();
      }
    };
  }
}

export const mesmTts = new MesmTtsController();
