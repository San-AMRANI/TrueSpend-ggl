/**
 * Voice catalog, settings persistence, and spoken-text formatters for TrueSpend's
 * client-side WebAssembly speech engine (mesm-tts) and SPEX companion narration.
 */

import type { FinancialFact } from './financialFacts';

export type MesmVoiceId =
  | 'edwin'
  | 'heart'
  | 'wren'
  | 'everly'
  | 'hadley'
  | 'bryony'
  | 'maeve'
  | 'miles'
  | 'trevor'
  | 'hugh';

export type SpeechEngineMode = 'mesm-tts' | 'browser';
export type SpexFactSpeakDetail = 'concise' | 'full';

export interface MesmVoiceJoinSpec {
  gap_scale: number;
  lead_keep_s: number;
}

export interface MesmVoiceSpec {
  id: MesmVoiceId;
  name: string;
  gender: 'male' | 'female';
  accent: 'uk' | 'us';
  tag: string;
  about: string;
  sampleLine: string;
  kind: 'paradee' | 'pv';
  localPath: string;
  remoteUrl: string;
  bytes: number;
  bundledLocally: boolean;
  gainDb: number;
  join: MesmVoiceJoinSpec | null;
  recommendedFor?: string;
}

export const HF_MESM_BASE_URL = 'https://huggingface.co/mesmertech/mesm-tts/resolve/main/web/';

export const MESM_VOICES: readonly MesmVoiceSpec[] = [
  {
    id: 'edwin',
    name: 'Edwin',
    gender: 'male',
    accent: 'uk',
    tag: 'Crisp · J.A.R.V.I.S.',
    about: 'Efficient and firm British articulation — ideal for Spex briefings, sir.',
    sampleLine: 'All financial telemetry is online, sir. Your safe-to-spend balance is ready.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/edwin.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/edwin.pdn`,
    bytes: 6914412,
    bundledLocally: true,
    gainDb: -1.8,
    join: { gap_scale: 0.92, lead_keep_s: 0.02 },
    recommendedFor: 'SPEX Default',
  },
  {
    id: 'heart',
    name: 'Heart',
    gender: 'female',
    accent: 'us',
    tag: 'Ultra-Fast',
    about: 'Warm, expressive US voice distilled into Paradee — smallest and fastest model.',
    sampleLine: 'This voice is synthesized directly on your device in real time.',
    kind: 'paradee',
    localPath: '/mesm-tts/v2/models/v2g.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}v2/models/v2g.pdn`,
    bytes: 2338472,
    bundledLocally: true,
    gainDb: 2.4,
    join: null,
    recommendedFor: 'Fastest (2.3 MB)',
  },
  {
    id: 'wren',
    name: 'Wren',
    gender: 'female',
    accent: 'us',
    tag: 'Natural',
    about: 'Clear, balanced American delivery with natural phrasing.',
    sampleLine: 'No server is reading this to you. Every word is generated right here on your device.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/wren.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/wren.pdn`,
    bytes: 5753308,
    bundledLocally: false,
    gainDb: 1.4,
    join: { gap_scale: 0.787, lead_keep_s: 0.02 },
  },
  {
    id: 'everly',
    name: 'Everly',
    gender: 'female',
    accent: 'us',
    tag: 'Soft',
    about: 'Rounded and soft-edged, with a calm, relaxed cadence.',
    sampleLine: 'Take a breath and review your cycle pace. Everything is well within your plan.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/everly.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/everly.pdn`,
    bytes: 5753308,
    bundledLocally: false,
    gainDb: 1.7,
    join: { gap_scale: 0.741, lead_keep_s: 0.02 },
  },
  {
    id: 'hadley',
    name: 'Hadley',
    gender: 'female',
    accent: 'us',
    tag: 'Calm',
    about: 'Settled, even, and measured with crisp consonants.',
    sampleLine: 'Your financial numbers never leave this tab. Speech runs locally in milliseconds.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/hadley.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/hadley.pdn`,
    bytes: 5753308,
    bundledLocally: false,
    gainDb: 2.2,
    join: { gap_scale: 0.496, lead_keep_s: 0.02 },
  },
  {
    id: 'bryony',
    name: 'Bryony',
    gender: 'female',
    accent: 'uk',
    tag: 'Warm',
    about: 'Full and rich British mid-range, brisk and personable.',
    sampleLine: 'Right then, let us review your savings velocity and upcoming subscriptions.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/bryony.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/bryony.pdn`,
    bytes: 5753308,
    bundledLocally: false,
    gainDb: 0.1,
    join: { gap_scale: 0.75, lead_keep_s: 0.02 },
  },
  {
    id: 'maeve',
    name: 'Maeve',
    gender: 'female',
    accent: 'uk',
    tag: 'Bright',
    about: 'Sparky and attentive British voice that gets right to the point.',
    sampleLine: 'Let us jump straight into your daily allowance and top budget highlights.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/maeve.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/maeve.pdn`,
    bytes: 5753308,
    bundledLocally: false,
    gainDb: 1.4,
    join: { gap_scale: 0.756, lead_keep_s: 0.02 },
  },
  {
    id: 'miles',
    name: 'Miles',
    gender: 'male',
    accent: 'us',
    tag: 'Resonant',
    about: 'Resonant and decisive American voice with confident range.',
    sampleLine: 'Here is today’s financial headline: your savings rate is trending ahead of target.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/miles.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/miles.pdn`,
    bytes: 5753308,
    bundledLocally: false,
    gainDb: 2.8,
    join: { gap_scale: 0.597, lead_keep_s: 0.02 },
  },
  {
    id: 'trevor',
    name: 'Trevor',
    gender: 'male',
    accent: 'us',
    tag: 'Lively',
    about: 'Buoyant, upbeat energy over a resonant mid-low core.',
    sampleLine: 'Quick check-in: all your recurring bills for this cycle are accounted for.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/trevor.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/trevor.pdn`,
    bytes: 5753308,
    bundledLocally: false,
    gainDb: 1.2,
    join: { gap_scale: 0.905, lead_keep_s: 0.02 },
  },
  {
    id: 'hugh',
    name: 'Hugh',
    gender: 'male',
    accent: 'uk',
    tag: 'Gentle',
    about: 'Soft, calm British delivery with lively movement.',
    sampleLine: 'I will keep the briefing concise and clear so you stay ahead of payday.',
    kind: 'pv',
    localPath: '/mesm-tts/voices/hugh.pdn',
    remoteUrl: `${HF_MESM_BASE_URL}voices/hugh.pdn`,
    bytes: 5753308,
    bundledLocally: false,
    gainDb: -1.8,
    join: { gap_scale: 0.898, lead_keep_s: 0.02 },
  },
] as const;

export interface VoiceSettings {
  engine: SpeechEngineMode;
  voiceId: MesmVoiceId;
  speed: number;
  autoSpeakAiReplies: boolean;
  spexSpeakFacts: boolean;
  spexSpeakAlerts: boolean;
  spexFactSpeakDetail: SpexFactSpeakDetail;
  respectPrivacyMode: boolean;
  preferLocalLiveVoice: boolean;
}

export const VOICE_SETTINGS_STORAGE_KEY = 'truespend_voice_settings_v1';
export const VOICE_MODE_LEGACY_KEY = 'truespend_voice_mode';
export const VOICE_SETTINGS_EVENT = 'truespend:voiceSettingsChanged';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  engine: 'mesm-tts',
  voiceId: 'edwin',
  speed: 1.05,
  autoSpeakAiReplies: false,
  spexSpeakFacts: true,
  spexSpeakAlerts: false,
  spexFactSpeakDetail: 'full',
  respectPrivacyMode: true,
  preferLocalLiveVoice: false,
};

export function isValidMesmVoiceId(value: unknown): value is MesmVoiceId {
  return typeof value === 'string' && MESM_VOICES.some((v) => v.id === value);
}

export function getMesmVoiceById(voiceId?: string | null): MesmVoiceSpec {
  if (voiceId && isValidMesmVoiceId(voiceId)) {
    return MESM_VOICES.find((v) => v.id === voiceId) || MESM_VOICES[0];
  }
  return MESM_VOICES[0];
}

export function clampSpeechSpeed(speed: unknown): number {
  const num = Number(speed);
  if (!Number.isFinite(num)) return DEFAULT_VOICE_SETTINGS.speed;
  const clamped = Math.min(1.4, Math.max(0.7, num));
  return Math.round(clamped * 20) / 20;
}

export function sanitizeVoiceSettings(
  raw: Partial<VoiceSettings> | null | undefined,
  legacyAutoSpeak?: boolean,
): VoiceSettings {
  const engine: SpeechEngineMode = raw?.engine === 'browser' ? 'browser' : 'mesm-tts';
  const voiceId: MesmVoiceId = isValidMesmVoiceId(raw?.voiceId)
    ? raw.voiceId
    : DEFAULT_VOICE_SETTINGS.voiceId;
  const spexFactSpeakDetail: SpexFactSpeakDetail =
    raw?.spexFactSpeakDetail === 'concise' ? 'concise' : 'full';

  return {
    engine,
    voiceId,
    speed: clampSpeechSpeed(raw?.speed ?? DEFAULT_VOICE_SETTINGS.speed),
    autoSpeakAiReplies:
      typeof raw?.autoSpeakAiReplies === 'boolean'
        ? raw.autoSpeakAiReplies
        : Boolean(legacyAutoSpeak),
    spexSpeakFacts:
      typeof raw?.spexSpeakFacts === 'boolean'
        ? raw.spexSpeakFacts
        : DEFAULT_VOICE_SETTINGS.spexSpeakFacts,
    spexSpeakAlerts:
      typeof raw?.spexSpeakAlerts === 'boolean'
        ? raw.spexSpeakAlerts
        : DEFAULT_VOICE_SETTINGS.spexSpeakAlerts,
    spexFactSpeakDetail,
    respectPrivacyMode:
      typeof raw?.respectPrivacyMode === 'boolean'
        ? raw.respectPrivacyMode
        : DEFAULT_VOICE_SETTINGS.respectPrivacyMode,
    preferLocalLiveVoice:
      typeof raw?.preferLocalLiveVoice === 'boolean'
        ? raw.preferLocalLiveVoice
        : DEFAULT_VOICE_SETTINGS.preferLocalLiveVoice,
  };
}

export function loadVoiceSettings(): VoiceSettings {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
  try {
    const legacyAuto = localStorage.getItem(VOICE_MODE_LEGACY_KEY) === 'true';
    const rawText = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!rawText) {
      return sanitizeVoiceSettings(undefined, legacyAuto);
    }
    const parsed = JSON.parse(rawText) as Partial<VoiceSettings>;
    return sanitizeVoiceSettings(parsed, legacyAuto);
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export function saveVoiceSettings(patch: Partial<VoiceSettings>): VoiceSettings {
  const current = loadVoiceSettings();
  const next = sanitizeVoiceSettings({ ...current, ...patch }, current.autoSpeakAiReplies);

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
      localStorage.setItem(VOICE_MODE_LEGACY_KEY, next.autoSpeakAiReplies ? 'true' : 'false');
    } catch {
      // Ignore storage quota issues
    }
    try {
      window.dispatchEvent(new CustomEvent(VOICE_SETTINGS_EVENT, { detail: next }));
    } catch {
      // Ignore event dispatch failures
    }
  }

  return next;
}

/**
 * Formats a floating SPEX financial fact into crisp, natural English speech.
 * Respects privacy mode so raw monetary figures are withheld aloud when enabled.
 */
export function formatFinancialFactForSpeech(
  fact: Pick<FinancialFact, 'title' | 'value' | 'message' | 'type'>,
  options?: {
    isPrivacyMode?: boolean;
    respectPrivacyMode?: boolean;
    detail?: SpexFactSpeakDetail;
  },
): string {
  const shouldMask = Boolean(options?.isPrivacyMode && (options?.respectPrivacyMode ?? true));
  const detail = options?.detail ?? 'full';

  if (shouldMask) {
    return `${fact.title}, sir. Privacy mode is active, so figures are hidden.`;
  }

  const title = (fact.title || '').trim().replace(/[.!?]+$/, '');
  const value = (fact.value || '').trim();
  const message = (fact.message || '').trim();

  if (detail === 'concise') {
    return value ? `${title}: ${value}, sir.` : `${title}, sir.`;
  }

  const header = value ? `${title}: ${value}.` : `${title}.`;
  return message ? `${header} ${message}` : header;
}
