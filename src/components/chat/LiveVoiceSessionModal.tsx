import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  VolumeX,
  RefreshCw,
  Square,
  AlertCircle,
  Send,
  Video,
  VideoOff,
  MessageSquareText,
  X,
  SwitchCamera,
  CheckCircle2,
} from 'lucide-react';
import { SpexAvatar } from '../common/SpexAvatar';
import { cn } from '../../lib/utils';
import { getApiUrl, getWebSocketUrl, isNativePlatform } from '../../lib/capacitorBridge';
import {
  apiClient,
  getApiAccessToken,
  getJwtExpirationMs,
  refreshAccessSession,
} from '../../services/api/apiClient';
import {
  LiveCapabilitiesResponse,
  LiveSseEvent,
  LiveTransportMode,
  appendLiveTranscriptFragment,
  bytesToBase64,
  compactLiveContext,
  concatUint8Arrays,
  decodeBase64AudioToPcmFloat32,
  float32ToPcm16Bytes,
  formatCallDuration,
  isJwtTokenExpiringSoon,
  parseSseEventChunk,
  selectLiveTransport,
  shouldFallbackFromWebSocketToSse,
} from '../../lib/liveVoiceHelpers';
import { useVoiceSettings } from '../../hooks/useVoiceSettings';
import { speakText, stopAllSpeech } from '../../lib/speechEngine';

export const GEMINI_LIVE_VOICES = [
  { id: 'Zephyr', label: 'Zephyr', tone: 'Bright & Clear' },
  { id: 'Kore', label: 'Kore', tone: 'Calm & Composed' },
  { id: 'Puck', label: 'Puck', tone: 'Upbeat & Crisp' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Deep & Direct' },
  { id: 'Charon', label: 'Charon', tone: 'Warm & Steady' },
  { id: 'Aoede', label: 'Aoede', tone: 'Natural & Expressive' },
  { id: 'Orus', label: 'Orus', tone: 'Firm & Analytical' },
] as const;

export type GeminiLiveVoiceId = (typeof GEMINI_LIVE_VOICES)[number]['id'];

interface LiveTurnEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface LiveVoiceSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: string | null;
  aiContext: unknown;
  focusScopes: string[];
  onTurnCommitted?: (userTranscript: string, assistantTranscript: string) => void;
  onActionExecuted?: (summary: string, ok: boolean) => void;
}

function downsampleTo16kHz(samples: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return samples;
  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(samples.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < samples.length; i++) {
      accum += samples[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

const LIVE_QUICK_PROMPTS = [
  'What can I safely spend today, and are any bills due soon?',
  'Give me a quick rundown of my net worth across all accounts.',
  'How are my budgets and spending pace looking this cycle?',
];

const VAD_SPEECH_RMS_THRESHOLD = 0.022;
const VAD_SILENCE_MS = 950;
const VAD_MAX_UTTERANCE_MS = 16_000;
const VAD_PRE_ROLL_CHUNKS = 5;

function computeAnalyserEnergy(analyser: AnalyserNode | null, scratch: Uint8Array<ArrayBuffer>): number {
  if (!analyser) return 0;
  analyser.getByteTimeDomainData(scratch);
  let sumSq = 0;
  for (let i = 0; i < scratch.length; i++) {
    const normalized = (scratch[i] - 128) / 128;
    sumSq += normalized * normalized;
  }
  const rms = Math.sqrt(sumSq / scratch.length);
  return Math.min(1, rms * 4.2);
}

export const LiveVoiceSessionModal: React.FC<LiveVoiceSessionModalProps> = ({
  isOpen,
  onClose,
  token,
  aiContext,
  focusScopes,
  onTurnCommitted,
  onActionExecuted,
}) => {
  const [status, setStatus] = useState<'connecting' | 'ready' | 'processing' | 'speaking' | 'error' | 'closed'>(
    'connecting',
  );
  const [transportMode, setTransportMode] = useState<LiveTransportMode>('websocket');
  const [activeModel, setActiveModel] = useState<string>('gemini-4-live');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ summary: string; ok: boolean } | null>(null);
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isVadSpeaking, setIsVadSpeaking] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('environment');
  const [showTranscriptDrawer, setShowTranscriptDrawer] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [typedPrompt, setTypedPrompt] = useState('');
  const { voiceSettings } = useVoiceSettings();
  const [selectedVoice, setSelectedVoice] = useState<GeminiLiveVoiceId>(() => {
    try {
      const saved = localStorage.getItem('truespend_live_voice') as GeminiLiveVoiceId | null;
      if (saved && GEMINI_LIVE_VOICES.some((v) => v.id === saved)) return saved;
    } catch {}
    return 'Zephyr';
  });
  const [liveUserTranscript, setLiveUserTranscript] = useState('');
  const [liveAssistantTranscript, setLiveAssistantTranscript] = useState('');
  const [history, setHistory] = useState<LiveTurnEntry[]>([]);
  const [micLevel, setMicLevel] = useState(0);

  // Refs for real-time audio, video, canvas, & WebSocket/SSE callbacks
  const attemptIdRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const sseAbortRef = useRef<AbortController | null>(null);
  const transportModeRef = useRef<LiveTransportMode>('websocket');
  const isSessionReadyRef = useRef<boolean>(false);
  const activeVoiceRef = useRef<GeminiLiveVoiceId>(selectedVoice);
  const activeTokenRef = useRef<string | null>(token);
  const capabilitiesRef = useRef<LiveCapabilitiesResponse | null>(null);

  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const audioScheduleChainRef = useRef<Promise<void>>(Promise.resolve());
  const audioGenerationRef = useRef<number>(0);
  const pendingScheduledChunksRef = useRef<number>(0);
  const lastAiAudioEndedAtRef = useRef<number>(0);
  const bargeInFrameCountRef = useRef<number>(0);
  const receivedAudioForTurnRef = useRef<boolean>(false);
  const receivedOutputTranscriptForTurnRef = useRef<boolean>(false);
  const speechSynthesisActiveRef = useRef<boolean>(false);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silentSinkGainRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isMutedRef = useRef<boolean>(false);
  const isSpeakerMutedRef = useRef<boolean>(false);
  const isTurnBusyRef = useRef<boolean>(false);
  const statusRef = useRef<typeof status>(status);
  const userTranscriptAccRef = useRef<string>('');
  const assistantTranscriptAccRef = useRef<string>('');
  const historyRef = useRef<LiveTurnEntry[]>([]);
  const onTurnCommittedRef = useRef(onTurnCommitted);
  const onActionExecutedRef = useRef(onActionExecuted);
  const aiContextRef = useRef(aiContext);
  const focusScopesRef = useRef(focusScopes);

  // Camera vision streaming refs (1 FPS JPEG to Gemini 4 Live)
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const videoCaptureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoIntervalRef = useRef<number | null>(null);

  // Acoustic canvas & transcript auto-scroll refs
  const visualizerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeCaptionEndRef = useRef<HTMLDivElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  // VAD buffers for SSE voice turn capture
  const preRollChunksRef = useRef<Uint8Array[]>([]);
  const speechChunksRef = useRef<Uint8Array[]>([]);
  const vadActiveRef = useRef<boolean>(false);
  const vadSpeechStartedAtRef = useRef<number>(0);
  const vadLastVoiceAtRef = useRef<number>(0);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    onTurnCommittedRef.current = onTurnCommitted;
    onActionExecutedRef.current = onActionExecuted;
  }, [onTurnCommitted, onActionExecuted]);

  useEffect(() => {
    aiContextRef.current = aiContext;
    focusScopesRef.current = focusScopes;
  }, [aiContext, focusScopes]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  // Call duration timer
  useEffect(() => {
    if (!isOpen || (status !== 'ready' && status !== 'speaking' && status !== 'processing')) {
      if (!isOpen) setCallSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, status]);

  // Auto-scroll live subtitle box and transcript drawer so the latest spoken words stay visible
  useEffect(() => {
    activeCaptionEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    if (showTranscriptDrawer) {
      transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [history, liveUserTranscript, liveAssistantTranscript, showTranscriptDrawer]);

  const resolveFreshToken = useCallback(async (): Promise<string | null> => {
    let candidate = getApiAccessToken() || token || activeTokenRef.current;
    const expMs = candidate ? getJwtExpirationMs(candidate) : null;
    if (!candidate || isJwtTokenExpiringSoon(expMs)) {
      const refreshed = await refreshAccessSession();
      if (refreshed.status === 'ok' && refreshed.token) {
        candidate = refreshed.token;
      }
    }
    activeTokenRef.current = candidate || null;
    return activeTokenRef.current;
  }, [token]);

  const ensureOutputAudioContext = useCallback(() => {
    let outCtx = outputAudioCtxRef.current;
    if (!outCtx || outCtx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      // Prefer 24kHz for Gemini Live native audio output; fall back to browser default if rejected
      try {
        outCtx = new AudioCtx({ sampleRate: 24000 });
      } catch {
        outCtx = new AudioCtx();
      }
      outputAudioCtxRef.current = outCtx;

      const gain = outCtx.createGain();
      gain.gain.value = isSpeakerMutedRef.current ? 0 : 1;

      const analyser = outCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;

      gain.connect(analyser);
      analyser.connect(outCtx.destination);
      outputGainRef.current = gain;
      outputAnalyserRef.current = analyser;
    } else if (!outputGainRef.current) {
      const gain = outCtx.createGain();
      gain.gain.value = isSpeakerMutedRef.current ? 0 : 1;
      const analyser = outCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      gain.connect(analyser);
      analyser.connect(outCtx.destination);
      outputGainRef.current = gain;
      outputAnalyserRef.current = analyser;
    }
    return outCtx;
  }, []);

  const unlockOutputAudio = useCallback(() => {
    try {
      const outCtx = ensureOutputAudioContext();
      if (outCtx.state === 'suspended') {
        outCtx.resume().catch(() => {});
      }
      const silent = outCtx.createBuffer(1, 1, outCtx.sampleRate);
      const src = outCtx.createBufferSource();
      src.buffer = silent;
      src.connect(outCtx.destination);
      src.start(0);
    } catch {}
  }, [ensureOutputAudioContext]);

  const stopClientSpeechRef = useRef<(() => void) | null>(null);
  const voiceSettingsRef = useRef(voiceSettings);
  useEffect(() => {
    voiceSettingsRef.current = voiceSettings;
  }, [voiceSettings]);

  const stopQueuedOutputAudio = useCallback(() => {
    audioGenerationRef.current += 1;
    pendingScheduledChunksRef.current = 0;
    lastAiAudioEndedAtRef.current = 0;
    bargeInFrameCountRef.current = 0;
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {}
    });
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;

    if (stopClientSpeechRef.current) {
      stopClientSpeechRef.current();
      stopClientSpeechRef.current = null;
    }
    stopAllSpeech();
    speechSynthesisActiveRef.current = false;
  }, []);

  const stopCameraStream = useCallback(() => {
    if (videoIntervalRef.current !== null) {
      window.clearInterval(videoIntervalRef.current);
      videoIntervalRef.current = null;
    }
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      videoStreamRef.current = null;
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
    }
    setIsCameraOn(false);
  }, []);

  const startCameraStream = useCallback(
    async (facing: 'environment' | 'user' = cameraFacingMode) => {
      stopCameraStream();
      if (transportModeRef.current !== 'websocket' || !navigator.mediaDevices?.getUserMedia) {
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        videoStreamRef.current = stream;
        setIsCameraOn(true);

        // Attach to <video> element once mounted
        requestAnimationFrame(() => {
          if (videoElRef.current && videoStreamRef.current === stream) {
            videoElRef.current.srcObject = stream;
            videoElRef.current.play().catch(() => {});
          }
        });

        // Stream 1 FPS JPEG frames to Gemini 4 Live per Live API guidelines
        if (!videoCaptureCanvasRef.current) {
          videoCaptureCanvasRef.current = document.createElement('canvas');
        }
        videoIntervalRef.current = window.setInterval(() => {
          const videoEl = videoElRef.current;
          const ws = wsRef.current;
          if (
            !videoEl ||
            videoEl.readyState < 2 ||
            !ws ||
            ws.readyState !== WebSocket.OPEN ||
            !isSessionReadyRef.current
          ) {
            return;
          }
          const canvas = videoCaptureCanvasRef.current!;
          const maxDim = 640;
          const vw = videoEl.videoWidth || 640;
          const vh = videoEl.videoHeight || 480;
          const scale = Math.min(1, maxDim / Math.max(vw, vh));
          canvas.width = Math.max(160, Math.round(vw * scale));
          canvas.height = Math.max(120, Math.round(vh * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
          const base64 = dataUrl.split(',')[1];
          if (base64) {
            ws.send(JSON.stringify({ type: 'video', data: base64 }));
          }
        }, 1000);
      } catch {
        setMicWarning('Camera access was denied or unavailable on this device.');
        stopCameraStream();
      }
    },
    [cameraFacingMode, stopCameraStream],
  );

  // Sync camera stream to video element whenever isCameraOn mounts the element
  useEffect(() => {
    if (isCameraOn && videoElRef.current && videoStreamRef.current) {
      videoElRef.current.srcObject = videoStreamRef.current;
      videoElRef.current.play().catch(() => {});
    }
  }, [isCameraOn]);

  const speakWithBrowserFallback = useCallback((text: string) => {
    const cleanText = text.trim();
    if (!cleanText || isSpeakerMutedRef.current) return;

    if (stopClientSpeechRef.current) {
      stopClientSpeechRef.current();
      stopClientSpeechRef.current = null;
    }

    const vs = voiceSettingsRef.current;
    speechSynthesisActiveRef.current = true;
    setStatus('speaking');

    let stopHandle: (() => void) | null = null;
    let finishedEarly = false;

    const finalize = () => {
      finishedEarly = true;
      speechSynthesisActiveRef.current = false;
      if (!stopHandle || stopClientSpeechRef.current === stopHandle) {
        stopClientSpeechRef.current = null;
      }
      if (activeSourcesRef.current.size === 0 && !isTurnBusyRef.current) {
        setStatus((prev) => (prev === 'speaking' ? 'ready' : prev));
      }
    };

    stopHandle = speakText(cleanText, {
      voiceId: vs.voiceId,
      speed: vs.speed,
      engine: vs.engine,
      onStart: () => {
        speechSynthesisActiveRef.current = true;
        setStatus('speaking');
      },
      onEnd: finalize,
      onError: finalize,
    });

    if (!finishedEarly) {
      stopClientSpeechRef.current = stopHandle;
    }
  }, []);

  const flushCompletedTurn = useCallback(() => {
    const userTxt = userTranscriptAccRef.current.trim();
    const assistantTxt = assistantTranscriptAccRef.current.trim();
    if (!userTxt && !assistantTxt) return;

    setHistory((prev) => {
      const next = [...prev];
      if (userTxt) {
        next.push({ id: `u_${Date.now()}_${Math.random()}`, role: 'user', text: userTxt });
      }
      if (assistantTxt) {
        next.push({
          id: `a_${Date.now()}_${Math.random()}`,
          role: 'assistant',
          text: assistantTxt,
        });
      }
      return next.slice(-24);
    });

    if (onTurnCommittedRef.current && (userTxt || assistantTxt)) {
      onTurnCommittedRef.current(userTxt, assistantTxt);
    }

    userTranscriptAccRef.current = '';
    assistantTranscriptAccRef.current = '';
    setLiveUserTranscript('');
    setLiveAssistantTranscript('');
  }, []);

  const scheduleOutputPcmChunk = useCallback(
    (base64Pcm: string, mimeType?: string) => {
      if (isSpeakerMutedRef.current) return;
      const decoded = decodeBase64AudioToPcmFloat32(base64Pcm, 24000, mimeType);
      if (decoded.samples.length === 0) return;

      receivedAudioForTurnRef.current = true;
      pendingScheduledChunksRef.current += 1;
      const myGeneration = audioGenerationRef.current;

      audioScheduleChainRef.current = audioScheduleChainRef.current
        .then(async () => {
          try {
            if (audioGenerationRef.current !== myGeneration || isSpeakerMutedRef.current) return;
            const outCtx = ensureOutputAudioContext();
            if (outCtx.state === 'suspended') {
              await outCtx.resume().catch(() => {});
            }
            if (
              audioGenerationRef.current !== myGeneration ||
              outCtx.state === 'closed' ||
              isSpeakerMutedRef.current
            ) {
              return;
            }

            const destination = outputGainRef.current || outCtx.destination;
            const audioBuffer = outCtx.createBuffer(1, decoded.samples.length, decoded.sampleRate);
            audioBuffer.getChannelData(0).set(decoded.samples);

            const source = outCtx.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(destination);

            const now = outCtx.currentTime;
            const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
            nextStartTimeRef.current = startAt + audioBuffer.duration;

            activeSourcesRef.current.add(source);
            setStatus('speaking');

            source.onended = () => {
              activeSourcesRef.current.delete(source);
              lastAiAudioEndedAtRef.current = Date.now();
              if (
                activeSourcesRef.current.size === 0 &&
                pendingScheduledChunksRef.current === 0 &&
                !speechSynthesisActiveRef.current &&
                !isTurnBusyRef.current
              ) {
                setStatus((prev) => (prev === 'speaking' ? 'ready' : prev));
              }
            };

            source.start(startAt);
          } finally {
            pendingScheduledChunksRef.current = Math.max(0, pendingScheduledChunksRef.current - 1);
          }
        })
        .catch(() => {
          pendingScheduledChunksRef.current = Math.max(0, pendingScheduledChunksRef.current - 1);
        });
    },
    [ensureOutputAudioContext],
  );

  const handleServerEvent = useCallback(
    (msg: LiveSseEvent) => {
      if (msg.type === 'ready') {
        isSessionReadyRef.current = true;
        if (msg.transport) {
          transportModeRef.current = msg.transport;
          setTransportMode(msg.transport);
        }
        if (msg.model) {
          setActiveModel(msg.model);
        }
        setStatus((prev) => (prev === 'speaking' ? 'speaking' : 'ready'));
        return;
      }

      if (msg.type === 'setup_complete') {
        isSessionReadyRef.current = true;
        if (msg.model) setActiveModel(msg.model);
        setStatus((prev) => (prev === 'connecting' ? 'ready' : prev));
        return;
      }

      if (msg.type === 'pong' || msg.type === 'audio_status') {
        return;
      }

      if (msg.type === 'action_executed') {
        const ok = msg.ok !== false;
        const summary = msg.summary || (ok ? 'Action completed in TrueSpend' : msg.error || 'Action failed');
        setActionNotice({ summary, ok });
        onActionExecutedRef.current?.(summary, ok);
        return;
      }

      if (msg.type === 'input_transcript' && msg.text) {
        if (assistantTranscriptAccRef.current.trim()) {
          flushCompletedTurn();
        }
        receivedAudioForTurnRef.current = false;
        receivedOutputTranscriptForTurnRef.current = false;
        userTranscriptAccRef.current = appendLiveTranscriptFragment(
          userTranscriptAccRef.current,
          msg.text,
        );
        setLiveUserTranscript(userTranscriptAccRef.current.trim());
        return;
      }

      if (msg.type === 'output_transcript' && msg.text) {
        receivedOutputTranscriptForTurnRef.current = true;
        assistantTranscriptAccRef.current = appendLiveTranscriptFragment(
          assistantTranscriptAccRef.current,
          msg.text,
        );
        setLiveAssistantTranscript(assistantTranscriptAccRef.current.trim());
        return;
      }

      if (msg.type === 'text' && msg.text && !receivedOutputTranscriptForTurnRef.current) {
        assistantTranscriptAccRef.current = appendLiveTranscriptFragment(
          assistantTranscriptAccRef.current,
          msg.text,
        );
        setLiveAssistantTranscript(assistantTranscriptAccRef.current.trim());
      }

      if (msg.audio) {
        // Always play the original native Gemini Live audio stream immediately as chunks arrive
        scheduleOutputPcmChunk(msg.audio, msg.mimeType);
      }

      if (msg.interrupted) {
        receivedOutputTranscriptForTurnRef.current = false;
        stopQueuedOutputAudio();
        flushCompletedTurn();
        if (!isTurnBusyRef.current) {
          setStatus('ready');
        }
      }

      if (msg.turnComplete || msg.type === 'turn_complete') {
        const completedAssistantText = assistantTranscriptAccRef.current.trim();
        const hadServerAudio = receivedAudioForTurnRef.current;
        receivedAudioForTurnRef.current = false;
        receivedOutputTranscriptForTurnRef.current = false;
        flushCompletedTurn();

        if (!hadServerAudio && completedAssistantText && !isSpeakerMutedRef.current) {
          speakWithBrowserFallback(completedAssistantText);
        } else if (
          activeSourcesRef.current.size === 0 &&
          pendingScheduledChunksRef.current === 0 &&
          !speechSynthesisActiveRef.current
        ) {
          setStatus('ready');
        }
      }

      if (msg.type === 'session_closed') {
        setStatus((prev) => (prev === 'error' ? 'error' : 'closed'));
        return;
      }

      if (msg.type === 'error') {
        setErrorMessage(msg.error || 'Live voice session encountered an error.');
        if (transportModeRef.current === 'sse') {
          setStatus('ready');
        } else {
          setStatus('error');
        }
      }
    },
    [
      flushCompletedTurn,
      scheduleOutputPcmChunk,
      speakWithBrowserFallback,
      stopQueuedOutputAudio,
    ],
  );

  const resetVadState = useCallback(() => {
    vadActiveRef.current = false;
    speechChunksRef.current = [];
    preRollChunksRef.current = [];
    vadSpeechStartedAtRef.current = 0;
    vadLastVoiceAtRef.current = 0;
    setIsVadSpeaking(false);
  }, []);

  const cleanupSession = useCallback(
    (bumpAttempt = true) => {
      if (bumpAttempt) {
        attemptIdRef.current += 1;
      }
      isSessionReadyRef.current = false;
      isTurnBusyRef.current = false;
      receivedAudioForTurnRef.current = false;
      receivedOutputTranscriptForTurnRef.current = false;
      resetVadState();
      flushCompletedTurn();
      stopQueuedOutputAudio();
      stopCameraStream();

      if (sseAbortRef.current) {
        try {
          sseAbortRef.current.abort();
        } catch {}
        sseAbortRef.current = null;
      }

      if (processorRef.current) {
        try {
          processorRef.current.onaudioprocess = null;
          processorRef.current.disconnect();
        } catch {}
        processorRef.current = null;
      }

      if (silentSinkGainRef.current) {
        try {
          silentSinkGainRef.current.disconnect();
        } catch {}
        silentSinkGainRef.current = null;
      }

      if (inputAnalyserRef.current) {
        try {
          inputAnalyserRef.current.disconnect();
        } catch {}
        inputAnalyserRef.current = null;
      }

      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.disconnect();
        } catch {}
        sourceNodeRef.current = null;
      }

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {}
        });
        mediaStreamRef.current = null;
      }

      if (inputAudioCtxRef.current) {
        try {
          inputAudioCtxRef.current.close();
        } catch {}
        inputAudioCtxRef.current = null;
      }

      if (outputAnalyserRef.current) {
        try {
          outputAnalyserRef.current.disconnect();
        } catch {}
        outputAnalyserRef.current = null;
      }

      if (outputGainRef.current) {
        try {
          outputGainRef.current.disconnect();
        } catch {}
        outputGainRef.current = null;
      }

      if (outputAudioCtxRef.current) {
        try {
          outputAudioCtxRef.current.close();
        } catch {}
        outputAudioCtxRef.current = null;
      }

      if (wsRef.current) {
        try {
          wsRef.current.onopen = null;
          wsRef.current.onclose = null;
          wsRef.current.onerror = null;
          wsRef.current.onmessage = null;
          if (
            wsRef.current.readyState === WebSocket.OPEN ||
            wsRef.current.readyState === WebSocket.CONNECTING
          ) {
            wsRef.current.close();
          }
        } catch {}
        wsRef.current = null;
      }

      setMicLevel(0);
    },
    [flushCompletedTurn, resetVadState, stopCameraStream, stopQueuedOutputAudio],
  );

  const sendSseVoiceTurn = useCallback(
    async (payload: { audioBase64?: string; text?: string }) => {
      const myAttemptId = attemptIdRef.current;
      if (isTurnBusyRef.current) return;

      isTurnBusyRef.current = true;
      receivedAudioForTurnRef.current = false;
      receivedOutputTranscriptForTurnRef.current = false;
      setErrorMessage(null);
      setStatus('processing');

      if (payload.text) {
        userTranscriptAccRef.current = payload.text;
        setLiveUserTranscript(payload.text);
      }

      const controller = new AbortController();
      sseAbortRef.current = controller;

      try {
        const freshToken = await resolveFreshToken();
        if (attemptIdRef.current !== myAttemptId) return;

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (freshToken) {
          headers['Authorization'] = `Bearer ${freshToken}`;
        }
        if (isNativePlatform()) {
          headers['X-Client-Platform'] = 'capacitor';
        }

        const compactContext = compactLiveContext(aiContextRef.current, 85_000);
        const turnPath = capabilitiesRef.current?.sseTurnPath || '/api/chat/live-turn';

        const response = await fetch(getApiUrl(turnPath), {
          method: 'POST',
          credentials: 'include',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            audioBase64: payload.audioBase64,
            audioMimeType: payload.audioBase64 ? 'audio/pcm;rate=16000' : undefined,
            text: payload.text,
            voiceName: activeVoiceRef.current,
            contextData: compactContext,
            focusScopes: focusScopesRef.current,
            history: historyRef.current.slice(-6).map((h) => ({ role: h.role, text: h.text })),
            enableActions: true,
          }),
        });

        if (!response.ok || !response.body) {
          const errPayload = await response.json().catch(() => ({}));
          throw new Error(
            errPayload.error || `Live voice request failed (${response.status})`,
          );
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (attemptIdRef.current !== myAttemptId) {
            await reader.cancel().catch(() => {});
            return;
          }
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSseEventChunk(buffer);
          buffer = parsed.remainder;
          for (const evt of parsed.events) {
            handleServerEvent(evt);
          }
        }

        if (buffer.trim()) {
          const trailing = parseSseEventChunk(`${buffer}\n\n`);
          for (const evt of trailing.events) {
            handleServerEvent(evt);
          }
        }

        if (attemptIdRef.current === myAttemptId) {
          const leftoverAssistantText = assistantTranscriptAccRef.current.trim();
          const hadServerAudio = receivedAudioForTurnRef.current;
          flushCompletedTurn();
          if (leftoverAssistantText && !hadServerAudio && !isSpeakerMutedRef.current) {
            speakWithBrowserFallback(leftoverAssistantText);
          } else if (
            activeSourcesRef.current.size === 0 &&
            pendingScheduledChunksRef.current === 0 &&
            !speechSynthesisActiveRef.current
          ) {
            setStatus((prev) => (prev === 'error' ? 'error' : 'ready'));
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || attemptIdRef.current !== myAttemptId) {
          return;
        }
        setErrorMessage(
          err?.message || 'Unable to process live voice response. Please try again.',
        );
        setStatus('error');
      } finally {
        if (sseAbortRef.current === controller) {
          sseAbortRef.current = null;
        }
        isTurnBusyRef.current = false;
      }
    },
    [flushCompletedTurn, handleServerEvent, resolveFreshToken, speakWithBrowserFallback],
  );

  const wireMicrophonePipeline = useCallback(
    (stream: MediaStream, inCtx: AudioContext, attemptId: number) => {
      const source = inCtx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      const analyser = inCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      inputAnalyserRef.current = analyser;

      const processor = inCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      // Silent 0-gain sink keeps ScriptProcessorNode active with zero acoustic speaker feedback
      const zeroGain = inCtx.createGain();
      zeroGain.gain.value = 0;
      silentSinkGainRef.current = zeroGain;

      processor.onaudioprocess = (e) => {
        if (attemptIdRef.current !== attemptId) return;
        if (isMutedRef.current) {
          setMicLevel(0);
          if (vadActiveRef.current) resetVadState();
          return;
        }

        const rawChannel = e.inputBuffer.getChannelData(0);

        let sumSq = 0;
        for (let i = 0; i < rawChannel.length; i += 4) {
          sumSq += rawChannel[i] * rawChannel[i];
        }
        const rms = Math.sqrt(sumSq / (rawChannel.length / 4));
        setMicLevel(Math.min(1, rms * 6));

        const samples16k = downsampleTo16kHz(rawChannel, inCtx.sampleRate);
        const pcmBytes = float32ToPcm16Bytes(samples16k);

        const isAiAudioPlaying =
          activeSourcesRef.current.size > 0 ||
          pendingScheduledChunksRef.current > 0 ||
          Date.now() - lastAiAudioEndedAtRef.current < 400;

        if (transportModeRef.current === 'websocket') {
          if (
            !isSessionReadyRef.current ||
            !wsRef.current ||
            wsRef.current.readyState !== WebSocket.OPEN
          ) {
            return;
          }
          // Protect against acoustic speaker echo falsely triggering Gemini's server-side VAD barge-in
          // and cutting off Spex mid-sentence; allow deliberate loud speech (2+ consecutive frames) to barge in.
          if (isAiAudioPlaying) {
            if (rms >= 0.085) {
              bargeInFrameCountRef.current += 1;
            } else {
              bargeInFrameCountRef.current = 0;
            }
            if (bargeInFrameCountRef.current < 2) {
              return;
            }
          } else {
            bargeInFrameCountRef.current = 0;
          }
          const base64Audio = bytesToBase64(pcmBytes);
          wsRef.current.send(JSON.stringify({ audio: base64Audio }));
          return;
        }

        // SSE hands-free VAD turn capture when running on serverless / HTTP fallback
        if (isTurnBusyRef.current || isAiAudioPlaying) {
          return;
        }

        const now = Date.now();
        if (rms >= VAD_SPEECH_RMS_THRESHOLD) {
          if (!vadActiveRef.current) {
            vadActiveRef.current = true;
            vadSpeechStartedAtRef.current = now;
            speechChunksRef.current = [...preRollChunksRef.current];
            setIsVadSpeaking(true);
          }
          vadLastVoiceAtRef.current = now;
          speechChunksRef.current.push(pcmBytes);

          if (now - vadSpeechStartedAtRef.current >= VAD_MAX_UTTERANCE_MS) {
            const merged = concatUint8Arrays(speechChunksRef.current);
            resetVadState();
            if (merged.byteLength > 3200) {
              sendSseVoiceTurn({ audioBase64: bytesToBase64(merged) });
            }
          }
        } else if (vadActiveRef.current) {
          speechChunksRef.current.push(pcmBytes);
          if (now - vadLastVoiceAtRef.current >= VAD_SILENCE_MS) {
            const merged = concatUint8Arrays(speechChunksRef.current);
            resetVadState();
            if (merged.byteLength > 3200) {
              sendSseVoiceTurn({ audioBase64: bytesToBase64(merged) });
            }
          }
        } else {
          preRollChunksRef.current.push(pcmBytes);
          if (preRollChunksRef.current.length > VAD_PRE_ROLL_CHUNKS) {
            preRollChunksRef.current.shift();
          }
        }
      };

      source.connect(analyser);
      analyser.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(inCtx.destination);
    },
    [resetVadState, sendSseVoiceTurn],
  );

  const activateSseTransport = useCallback(
    (attemptId: number) => {
      if (attemptIdRef.current !== attemptId) return;
      transportModeRef.current = 'sse';
      isSessionReadyRef.current = true;
      setTransportMode('sse');
      setErrorMessage(null);
      setStatus('ready');
    },
    [],
  );

  const startLiveSession = useCallback(
    async (voiceToUse: GeminiLiveVoiceId = selectedVoice, forceSse = false) => {
      cleanupSession(true);
      const myAttemptId = attemptIdRef.current;
      activeVoiceRef.current = voiceToUse;
      setStatus('connecting');
      setErrorMessage(null);
      setMicWarning(null);
      setCallSeconds(0);

      try {
        unlockOutputAudio();

        // 1. Ensure a non-expired access token before opening WebSocket or SSE
        const freshToken = await resolveFreshToken();
        if (attemptIdRef.current !== myAttemptId) return;

        // 2. Discover backend live transport capabilities (Node WebSocket vs Vercel Serverless SSE)
        let capabilities: LiveCapabilitiesResponse | null = null;
        if (!forceSse) {
          try {
            capabilities = await apiClient.get<LiveCapabilitiesResponse>(
              '/api/chat/live-capabilities',
              freshToken,
            );
            capabilitiesRef.current = capabilities;
          } catch {
            capabilities = null;
          }
        }
        if (attemptIdRef.current !== myAttemptId) return;

        if (capabilities && capabilities.geminiConfigured === false) {
          setErrorMessage(
            'Gemini API key is not configured on the server. Please check Settings > Secrets.',
          );
          setStatus('error');
          return;
        }

        // 3. Acquire microphone cleanly (non-fatal if denied/absent — quick prompts still work)
        let micStream: MediaStream | null = null;
        if (navigator.mediaDevices?.getUserMedia) {
          try {
            micStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                channelCount: 1,
                sampleRate: 16000,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
          } catch (micErr: any) {
            const isPermDenied =
              micErr?.name === 'NotAllowedError' || micErr?.name === 'PermissionDeniedError';
            setMicWarning(
              isPermDenied
                ? 'Microphone access is blocked. Tap Captions to type or choose a starter.'
                : 'No microphone detected. Tap Captions to ask Spex by text.',
            );
          }
        } else {
          setMicWarning(
            'Microphone unavailable in this browser context. Open Captions to type a question.',
          );
        }

        if (attemptIdRef.current !== myAttemptId) {
          micStream?.getTracks().forEach((t) => t.stop());
          return;
        }

        if (micStream) {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          mediaStreamRef.current = micStream;
          let inCtx: AudioContext;
          try {
            inCtx = new AudioCtx({ sampleRate: 16000 });
          } catch {
            inCtx = new AudioCtx();
          }
          inputAudioCtxRef.current = inCtx;
          wireMicrophonePipeline(micStream, inCtx, myAttemptId);
        }

        // 4. Connect chosen transport (WebSocket Gemini 4 Live on Node/Cloud Run, SSE on Serverless)
        const chosenTransport = selectLiveTransport(capabilities, forceSse);

        if (chosenTransport === 'sse') {
          activateSseTransport(myAttemptId);
          return;
        }

        transportModeRef.current = 'websocket';
        setTransportMode('websocket');

        let wsTicket: string | null = null;
        try {
          const ticketResp = await apiClient.post<{ ticket?: string }>(
            '/api/chat/live-ticket',
            {},
            freshToken,
          );
          wsTicket = ticketResp?.ticket || null;
        } catch {
          wsTicket = null;
        }
        if (attemptIdRef.current !== myAttemptId) return;

        if (!wsTicket) {
          if (capabilities?.sseVoiceSupported ?? true) {
            activateSseTransport(myAttemptId);
            return;
          }
          setErrorMessage('Unable to obtain a secure voice stream ticket. Please try again.');
          setStatus('error');
          return;
        }

        const wsPath = capabilities?.wsPath || '/api/live';
        const wsUrl = getWebSocketUrl(wsPath, wsTicket, 'ticket');
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        let wasEverReady = false;
        let fallbackTriggered = false;

        const triggerFallbackToSse = () => {
          if (fallbackTriggered || attemptIdRef.current !== myAttemptId) return;
          fallbackTriggered = true;
          try {
            ws.onopen = null;
            ws.onmessage = null;
            ws.onerror = null;
            ws.onclose = null;
            if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
              ws.close();
            }
          } catch {}
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          activateSseTransport(myAttemptId);
        };

        ws.onopen = () => {
          if (attemptIdRef.current !== myAttemptId) {
            ws.close();
            return;
          }
          ws.send(
            JSON.stringify({
              type: 'init',
              voiceName: voiceToUse,
              contextData: compactLiveContext(aiContextRef.current, 85_000),
              focusScopes: focusScopesRef.current,
              enableActions: true,
            }),
          );
        };

        ws.onmessage = (event) => {
          if (attemptIdRef.current !== myAttemptId) return;
          try {
            const msg = JSON.parse(event.data) as LiveSseEvent;
            if (msg.type === 'ready' || msg.type === 'setup_complete') {
              wasEverReady = true;
            }
            if (msg.type === 'fallback_to_sse') {
              triggerFallbackToSse();
              return;
            }
            if (
              msg.type === 'error' &&
              !String(msg.error || '').includes('GEMINI_API_KEY') &&
              shouldFallbackFromWebSocketToSse({
                wasEverReady,
                manuallyClosed: false,
                sseVoiceSupported: capabilities?.sseVoiceSupported ?? true,
              })
            ) {
              triggerFallbackToSse();
              return;
            }
            handleServerEvent(msg);
          } catch {}
        };

        ws.onerror = () => {
          if (attemptIdRef.current !== myAttemptId) return;
          if (
            shouldFallbackFromWebSocketToSse({
              wasEverReady,
              manuallyClosed: false,
              sseVoiceSupported: capabilities?.sseVoiceSupported ?? true,
            })
          ) {
            triggerFallbackToSse();
            return;
          }
          setErrorMessage(
            'Unable to connect to the Gemini Live voice stream. Please try reconnecting.',
          );
          setStatus('error');
        };

        ws.onclose = () => {
          if (attemptIdRef.current !== myAttemptId || fallbackTriggered) return;
          if (
            shouldFallbackFromWebSocketToSse({
              wasEverReady,
              manuallyClosed: false,
              sseVoiceSupported: capabilities?.sseVoiceSupported ?? true,
            })
          ) {
            triggerFallbackToSse();
            return;
          }
          setStatus((prev) => (prev === 'error' ? 'error' : 'closed'));
        };
      } catch (err: any) {
        if (attemptIdRef.current !== myAttemptId) return;
        setErrorMessage(
          err?.message || 'Could not start microphone or Gemini Live session.',
        );
        setStatus('error');
      }
    },
    [
      activateSseTransport,
      cleanupSession,
      handleServerEvent,
      resolveFreshToken,
      selectedVoice,
      unlockOutputAudio,
      wireMicrophonePipeline,
    ],
  );

  useEffect(() => {
    if (isOpen) {
      startLiveSession(selectedVoice);
    } else {
      cleanupSession(true);
    }
    return () => {
      cleanupSession(true);
    };
  }, [isOpen]);

  // 60fps real-time dual-analyser acoustic ring & waveform canvas
  useEffect(() => {
    if (!isOpen) return;
    const canvas = visualizerCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const inputScratch = new Uint8Array(new ArrayBuffer(128));
    const outputScratch = new Uint8Array(new ArrayBuffer(128));
    const freqScratch = new Uint8Array(new ArrayBuffer(64));

    let rafId = 0;
    let smoothedEnergy = 0;
    let phase = 0;

    const renderFrame = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssSize = 260;
      if (canvas.width !== cssSize * dpr || canvas.height !== cssSize * dpr) {
        canvas.width = cssSize * dpr;
        canvas.height = cssSize * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssSize, cssSize);

      const cx = cssSize / 2;
      const cy = cssSize / 2;
      const currentStatus = statusRef.current;

      const outEnergy = computeAnalyserEnergy(outputAnalyserRef.current, outputScratch);
      const inEnergy = isMutedRef.current
        ? 0
        : computeAnalyserEnergy(inputAnalyserRef.current, inputScratch);

      const isAiActive = currentStatus === 'speaking' || outEnergy > 0.03;
      const isThinking = currentStatus === 'connecting' || currentStatus === 'processing';
      const targetEnergy = isAiActive
        ? Math.max(0.22, outEnergy)
        : isThinking
          ? 0.25
          : Math.max(0.04, inEnergy);

      smoothedEnergy += (targetEnergy - smoothedEnergy) * 0.16;
      if (!prefersReducedMotion) {
        phase += isAiActive ? 0.055 : isThinking ? 0.045 : 0.02;
      }

      // Color system aligned to real audio state (Cobalt = Spex speaking, Teal = Listening, Amber = Connecting/Thinking)
      const rgb = isAiActive
        ? '79, 70, 229' // Indigo 600
        : isThinking
          ? '217, 119, 6' // Amber 600
          : inEnergy > 0.05
            ? '16, 185, 129' // Emerald 500
            : '100, 116, 139'; // Slate 500

      // Soft acoustic ambient glow driven solely by real energy
      const glowRadius = 78 + smoothedEnergy * 42;
      const glow = ctx.createRadialGradient(cx, cy, 38, cx, cy, glowRadius);
      glow.addColorStop(0, `rgba(${rgb}, ${0.14 + smoothedEnergy * 0.22})`);
      glow.addColorStop(0.65, `rgba(${rgb}, ${0.05 + smoothedEnergy * 0.08})`);
      glow.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // Concentric harmonic rings
      const activeAnalyser = isAiActive ? outputAnalyserRef.current : inputAnalyserRef.current;
      if (activeAnalyser && !isMutedRef.current) {
        activeAnalyser.getByteFrequencyData(freqScratch);
      } else {
        freqScratch.fill(0);
      }

      const ringCount = 2;
      for (let r = 0; r < ringCount; r++) {
        const baseRadius = 60 + r * 14 + smoothedEnergy * (10 + r * 8);
        const points = 64;
        ctx.beginPath();
        for (let i = 0; i <= points; i++) {
          const angle = (i / points) * Math.PI * 2;
          const binIndex = Math.floor(((i % points) / points) * 24);
          const freqAmp = (freqScratch[binIndex] || 0) / 255;
          const harmonic =
            Math.sin(angle * (3 + r * 2) + phase * (r === 0 ? 1 : -1.3)) *
              (2 + smoothedEnergy * 6) +
            freqAmp * (12 + r * 5);
          const radius = baseRadius + harmonic;
          const x = cx + Math.cos(angle) * radius;
          const y = cy + Math.sin(angle) * radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${rgb}, ${r === 0 ? 0.48 + smoothedEnergy * 0.35 : 0.18 + smoothedEnergy * 0.2})`;
        ctx.lineWidth = r === 0 ? 1.75 : 1;
        ctx.stroke();
      }

      // Precision radial equalizer ticks around the outer perimeter
      const barCount = 40;
      const innerTickR = 84;
      for (let i = 0; i < barCount; i++) {
        const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
        const binIndex = Math.floor((i / barCount) * 28);
        const freqVal = (freqScratch[binIndex] || 0) / 255;
        const waveVal =
          0.5 + 0.5 * Math.sin(angle * 4 + phase * 1.4);
        const barLen =
          3 +
          (freqVal > 0.02
            ? freqVal * 20
            : smoothedEnergy * 10 * waveVal);

        const x1 = cx + Math.cos(angle) * innerTickR;
        const y1 = cy + Math.sin(angle) * innerTickR;
        const x2 = cx + Math.cos(angle) * (innerTickR + barLen);
        const y2 = cy + Math.sin(angle) * (innerTickR + barLen);

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = `rgba(${rgb}, ${0.22 + Math.min(0.65, freqVal * 0.7 + smoothedEnergy * 0.3)})`;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen]);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      if (next) {
        setMicLevel(0);
        resetVadState();
        // Signal end-of-speech to Gemini Live so it replies immediately instead of waiting on silence
        if (
          transportModeRef.current === 'websocket' &&
          wsRef.current &&
          wsRef.current.readyState === WebSocket.OPEN &&
          isSessionReadyRef.current
        ) {
          wsRef.current.send(JSON.stringify({ type: 'audio_stream_end' }));
        }
      }
      return next;
    });
  }, [resetVadState]);

  const handleToggleSpeaker = () => {
    setIsSpeakerMuted((prev) => {
      const next = !prev;
      isSpeakerMutedRef.current = next;
      if (outputGainRef.current) {
        outputGainRef.current.gain.value = next ? 0 : 1;
      }
      if (next) {
        stopQueuedOutputAudio();
      } else {
        unlockOutputAudio();
      }
      return next;
    });
  };

  const handleToggleCamera = () => {
    if (isCameraOn) {
      stopCameraStream();
    } else {
      void startCameraStream(cameraFacingMode);
    }
  };

  const handleFlipCamera = () => {
    const nextFacing = cameraFacingMode === 'environment' ? 'user' : 'environment';
    setCameraFacingMode(nextFacing);
    if (isCameraOn) {
      void startCameraStream(nextFacing);
    }
  };

  const handleVoiceChange = (voiceId: GeminiLiveVoiceId) => {
    unlockOutputAudio();
    setSelectedVoice(voiceId);
    activeVoiceRef.current = voiceId;
    try {
      localStorage.setItem('truespend_live_voice', voiceId);
    } catch {}
    startLiveSession(voiceId, transportModeRef.current === 'sse');
  };

  const handleSendTextTurn = (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    unlockOutputAudio();
    stopQueuedOutputAudio();
    receivedAudioForTurnRef.current = false;

    if (transportModeRef.current === 'websocket') {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      userTranscriptAccRef.current = trimmed;
      setLiveUserTranscript(trimmed);
      wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
      return;
    }

    sendSseVoiceTurn({ text: trimmed });
  };

  const handleInterrupt = () => {
    if (sseAbortRef.current) {
      try {
        sseAbortRef.current.abort();
      } catch {}
      sseAbortRef.current = null;
    }
    isTurnBusyRef.current = false;
    receivedAudioForTurnRef.current = false;
    receivedOutputTranscriptForTurnRef.current = false;
    stopQueuedOutputAudio();
    setStatus('ready');
  };

  const handleClose = useCallback(() => {
    cleanupSession(true);
    onClose();
  }, [cleanupSession, onClose]);

  // Keyboard shortcuts: Esc to end call, Space to mute/unmute when not typing
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
        return;
      }
      if (
        e.code === 'Space' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        handleToggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose, handleToggleMute, isOpen]);

  if (!isOpen) return null;

  const isSpeaking = status === 'speaking';
  const isProcessing = status === 'processing';
  const isConnected = status === 'ready' || status === 'speaking' || status === 'processing';
  const isListeningActive =
    status === 'ready' && !isMuted && (isVadSpeaking || micLevel > 0.04);

  const activeCaptionSpeaker = liveAssistantTranscript
    ? 'Spex'
    : liveUserTranscript
      ? 'You'
      : history.length > 0
        ? history[history.length - 1].role === 'assistant'
          ? 'Spex'
          : 'You'
        : null;

  const activeCaptionText =
    liveAssistantTranscript ||
    liveUserTranscript ||
    (history.length > 0 ? history[history.length - 1].text : '');

  const statusHeadline =
    status === 'connecting'
      ? 'Connecting to Gemini Live…'
      : status === 'processing'
        ? 'Spex is thinking…'
        : status === 'speaking'
          ? 'Spex is speaking'
          : status === 'error'
            ? 'Connection interrupted'
            : status === 'closed'
              ? 'Call ended'
              : isMuted
                ? 'Microphone muted'
                : isListeningActive
                  ? 'Listening…'
                  : 'Listening — speak naturally';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Spex Live Voice Call"
      className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-6 bg-slate-950/75 backdrop-blur-md animate-fadeIn"
    >
      <div className="relative w-full max-w-xl rounded-3xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Top Call Bar — Clean 2-zone header with quiet unboxed metadata */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-50 truncate">
                Spex Live
              </h3>
              {isConnected && (
                <span
                  aria-label="Live stream connected"
                  className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                />
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              <span className="truncate">
                {transportMode === 'websocket'
                  ? `Gemini Live (${activeModel})`
                  : `Gemini Live Stream (${activeModel})`}
              </span>
              {isConnected && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatCallDuration(callSeconds)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Select Gemini Live voice"
              value={selectedVoice}
              onChange={(e) => handleVoiceChange(e.target.value as GeminiLiveVoiceId)}
              className="h-9 px-2.5 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              {GEMINI_LIVE_VOICES.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label} — {voice.tone}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Close live voice modal"
              className="h-9 w-9 rounded-xl inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Center Acoustic Call Stage — Single Dominant Focal Anchor */}
        <div className="relative flex-1 flex flex-col items-center justify-center px-6 py-6 bg-slate-50/70 dark:bg-slate-950 overflow-y-auto">
          {/* Optional Live Camera Feed (1 FPS Gemini 4 Live Vision for receipts/screens) */}
          {isCameraOn && (
            <div className="relative w-full max-w-xs mb-4 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black aspect-video shadow-md">
              <video
                ref={videoElRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between text-[11px] text-white">
                <span className="font-medium">Sharing camera with Spex</span>
                <button
                  type="button"
                  onClick={handleFlipCamera}
                  aria-label="Switch camera"
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors"
                >
                  <SwitchCamera className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Real-Time Dual-Analyser Acoustic Halo + Spex Avatar */}
          <div className="relative flex items-center justify-center w-[260px] h-[260px] shrink-0">
            <canvas
              ref={visualizerCanvasRef}
              aria-hidden="true"
              className="absolute inset-0 w-[260px] h-[260px] pointer-events-none"
            />
            <div
              className={cn(
                'relative z-10 rounded-full p-2.5 border transition-transform duration-200 bg-white dark:bg-slate-900 shadow-lg',
                isSpeaking
                  ? 'border-indigo-500/70 scale-[1.04]'
                  : isListeningActive
                    ? 'border-emerald-500/70 scale-[1.03]'
                    : isProcessing
                      ? 'border-amber-500/60'
                      : 'border-slate-200 dark:border-slate-800',
              )}
            >
              <SpexAvatar
                className="h-24 w-24"
                animated
                clickable={false}
                state={
                  status === 'connecting' || isProcessing
                    ? 'running'
                    : isSpeaking
                      ? 'waving'
                      : isListeningActive
                        ? 'waiting'
                        : 'idle'
                }
              />
            </div>
          </div>

          {/* Crisp Call State Label */}
          <p className="mt-1 text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {statusHeadline}
          </p>

          {/* Live Real-Time Subtitle / Caption Line — scrollable full text with zero line-clamp truncation */}
          <div className="mt-3 w-full max-w-md min-h-[56px] flex flex-col items-center justify-center text-center px-2">
            {activeCaptionText ? (
              <div className="w-full space-y-1">
                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  {activeCaptionSpeaker}
                </span>
                <div className="max-h-36 overflow-y-auto px-2 py-1 rounded-xl bg-white/70 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800/70">
                  <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">
                    {activeCaptionText}
                  </p>
                  <div ref={activeCaptionEndRef} />
                </div>
              </div>
            ) : (
              <div className="w-full space-y-1.5 pt-1">
                {LIVE_QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={status !== 'ready' && status !== 'speaking'}
                    onClick={() => handleSendTextTurn(prompt)}
                    className="w-full text-left rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/80 hover:border-indigo-400 dark:hover:border-indigo-600 px-3.5 py-2 text-xs text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-45 cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>

          {actionNotice && (
            <div
              className={cn(
                'mt-3 w-full max-w-md rounded-xl border px-3.5 py-2 text-left flex items-center gap-2 text-xs',
                actionNotice.ok
                  ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300',
              )}
            >
              {actionNotice.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span className="flex-1 leading-snug">{actionNotice.summary}</span>
            </div>
          )}

          {micWarning && !errorMessage && (
            <p className="mt-3 max-w-md text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl px-3.5 py-2 text-center">
              {micWarning}
            </p>
          )}

          {errorMessage && (
            <div className="mt-3 w-full max-w-md rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-left flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <p className="flex-1 leading-snug">{errorMessage}</p>
              <button
                type="button"
                onClick={() => startLiveSession(selectedVoice)}
                aria-label="Reconnect live session"
                title="Reconnect live session"
                className="h-9 w-9 shrink-0 rounded-full inline-flex items-center justify-center bg-rose-600 hover:bg-rose-700 text-white transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Collapsible Transcript & Silent Input Drawer */}
        {showTranscriptDrawer && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col">
            <div className="overflow-y-auto px-5 py-3 space-y-2.5 max-h-[190px]">
              {history.length === 0 && !liveUserTranscript && !liveAssistantTranscript ? (
                <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-4">
                  Live captions will appear here as you speak with Spex.
                </p>
              ) : (
                <>
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className={cn(
                        'rounded-2xl px-3.5 py-2 text-xs leading-relaxed max-w-[88%]',
                        item.role === 'user'
                          ? 'bg-indigo-600 text-white ml-auto'
                          : 'bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-100 mr-auto border border-slate-200/70 dark:border-slate-800',
                      )}
                    >
                      <span className="block text-[10px] font-semibold opacity-70 mb-0.5">
                        {item.role === 'user' ? 'You' : 'Spex'}
                      </span>
                      {item.text}
                    </div>
                  ))}
                  {liveUserTranscript && (
                    <div className="rounded-2xl px-3.5 py-2 text-xs leading-relaxed max-w-[88%] bg-indigo-600/90 text-white ml-auto">
                      <span className="block text-[10px] font-semibold opacity-75 mb-0.5">
                        You
                      </span>
                      {liveUserTranscript}
                    </div>
                  )}
                  {liveAssistantTranscript && (
                    <div className="rounded-2xl px-3.5 py-2 text-xs leading-relaxed max-w-[88%] bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-100 mr-auto border border-indigo-300/60 dark:border-indigo-700/60">
                      <span className="block text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mb-0.5">
                        Spex
                      </span>
                      {liveAssistantTranscript}
                    </div>
                  )}
                  <div ref={transcriptEndRef} />
                </>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!typedPrompt.trim()) return;
                handleSendTextTurn(typedPrompt);
                setTypedPrompt('');
              }}
              className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-2"
            >
              <input
                type="text"
                value={typedPrompt}
                onChange={(e) => setTypedPrompt(e.target.value)}
                placeholder="Type a question for Spex to answer aloud…"
                disabled={status !== 'ready' && status !== 'speaking'}
                className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!typedPrompt.trim() || (status !== 'ready' && status !== 'speaking')}
                aria-label="Send voice prompt"
                className="h-10 w-10 rounded-xl inline-flex items-center justify-center bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* Bottom Call Control Dock */}
        <div
          data-testid="live-voice-controls"
          className="px-5 py-4 bg-white dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-center gap-3 sm:gap-4"
        >
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            title={isMuted ? 'Unmute microphone (Space)' : 'Mute microphone (Space)'}
            className={cn(
              'h-12 w-12 rounded-full inline-flex items-center justify-center border transition-all active:scale-95 cursor-pointer',
              isMuted
                ? 'bg-amber-100 dark:bg-amber-950/70 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800',
            )}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={handleToggleSpeaker}
            aria-label={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
            title={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
            className={cn(
              'h-12 w-12 rounded-full inline-flex items-center justify-center border transition-all active:scale-95 cursor-pointer',
              isSpeakerMuted
                ? 'bg-rose-100 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-300'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800',
            )}
          >
            {isSpeakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>

          {transportMode === 'websocket' && (
            <button
              type="button"
              onClick={handleToggleCamera}
              disabled={!isConnected}
              aria-label={isCameraOn ? 'Turn off camera' : 'Show camera to Spex'}
              title={isCameraOn ? 'Turn off camera' : 'Show receipt or screen to Spex'}
              className={cn(
                'h-12 w-12 rounded-full inline-flex items-center justify-center border transition-all active:scale-95 disabled:opacity-40 cursor-pointer',
                isCameraOn
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800',
              )}
            >
              {isCameraOn ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowTranscriptDrawer((prev) => !prev)}
            aria-label={showTranscriptDrawer ? 'Hide captions and keyboard' : 'Show captions and keyboard'}
            title={showTranscriptDrawer ? 'Hide transcript & keyboard' : 'Transcript & keyboard'}
            className={cn(
              'relative h-12 w-12 rounded-full inline-flex items-center justify-center border transition-all active:scale-95 cursor-pointer',
              showTranscriptDrawer
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800',
            )}
          >
            <MessageSquareText className="w-5 h-5" />
          </button>

          {(isSpeaking || isProcessing) && (
            <button
              type="button"
              onClick={handleInterrupt}
              aria-label="Interrupt Spex"
              title="Interrupt Spex"
              className="h-12 w-12 rounded-full inline-flex items-center justify-center bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 transition-all active:scale-95 cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          )}

          {(status === 'error' || status === 'closed') && (
            <button
              type="button"
              onClick={() => startLiveSession(selectedVoice)}
              aria-label="Reconnect live session"
              title="Reconnect live session"
              className="h-12 w-12 rounded-full inline-flex items-center justify-center bg-indigo-600 hover:bg-indigo-700 text-white transition-all active:scale-95 cursor-pointer"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            aria-label="End live voice session"
            title="End call (Esc)"
            className="h-12 w-14 rounded-full inline-flex items-center justify-center bg-rose-600 hover:bg-rose-700 text-white transition-all active:scale-95 shadow-sm cursor-pointer"
          >
            <PhoneOff className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
