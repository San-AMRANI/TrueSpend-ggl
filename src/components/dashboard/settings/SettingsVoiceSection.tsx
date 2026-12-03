import React, { useEffect, useState } from 'react';
import {
  AudioLines,
  Check,
  Download,
  Loader2,
  Play,
  Shield,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { Button } from '../../ui/Button';
import { useVoiceSettings } from '../../../hooks/useVoiceSettings';
import {
  getMesmVoiceById,
  MESM_VOICES,
  type MesmVoiceId,
} from '../../../lib/voiceSettings';
import { mesmTts, type MesmEngineStatus } from '../../../lib/mesmTtsEngine';
import { speakText, stopAllSpeech } from '../../../lib/speechEngine';

interface SettingsVoiceSectionProps {
  showToast?: (msg: string) => void;
}

export const SettingsVoiceSection: React.FC<SettingsVoiceSectionProps> = ({ showToast }) => {
  const { voiceSettings, updateVoiceSettings } = useVoiceSettings();
  const [engineStatus, setEngineStatus] = useState<MesmEngineStatus>(() => mesmTts.getStatus());
  const [cachedIds, setCachedIds] = useState<Set<MesmVoiceId>>(
    () => new Set(MESM_VOICES.filter((v) => v.bundledLocally).map((v) => v.id)),
  );
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [preloadingId, setPreloadingId] = useState<MesmVoiceId | null>(null);
  const [lastPreviewMetrics, setLastPreviewMetrics] = useState<{
    firstAudioMs: number;
    synthMs: number;
    audioSeconds: number;
  } | null>(null);

  useEffect(() => {
    const unsub = mesmTts.subscribe(setEngineStatus);
    mesmTts.getCachedVoiceIds().then((ids) => setCachedIds(new Set(ids)));
    return unsub;
  }, []);

  const activeVoice = getMesmVoiceById(voiceSettings.voiceId);

  const handleSelectVoice = async (voiceId: MesmVoiceId) => {
    stopAllSpeech();
    setIsPreviewPlaying(false);
    updateVoiceSettings({ voiceId });
    const spec = getMesmVoiceById(voiceId);
    showToast?.(`AI voice set to ${spec.name}.`);

    if (voiceSettings.engine === 'mesm-tts') {
      try {
        await mesmTts.preloadVoice(voiceId);
        const ids = await mesmTts.getCachedVoiceIds();
        setCachedIds(new Set(ids));
      } catch {
        // Preload failures will still fall back cleanly on playback
      }
    }
  };

  const handlePreviewVoice = async (voiceId: MesmVoiceId = voiceSettings.voiceId) => {
    if (isPreviewPlaying) {
      stopAllSpeech();
      setIsPreviewPlaying(false);
      return;
    }

    const spec = getMesmVoiceById(voiceId);
    updateVoiceSettings({ voiceId });

    speakText(spec.sampleLine, {
      voiceId,
      speed: voiceSettings.speed,
      engine: voiceSettings.engine,
      onStart: () => setIsPreviewPlaying(true),
      onEnd: () => {
        setIsPreviewPlaying(false);
        mesmTts.getCachedVoiceIds().then((ids) => setCachedIds(new Set(ids)));
      },
      onError: () => setIsPreviewPlaying(false),
      onMetrics: (m) => {
        setLastPreviewMetrics({
          firstAudioMs: m.firstAudioMs,
          synthMs: m.synthMs,
          audioSeconds: m.audioSeconds,
        });
      },
    });
  };

  const handlePreloadVoice = async (e: React.MouseEvent, voiceId: MesmVoiceId) => {
    e.stopPropagation();
    if (preloadingId) return;
    setPreloadingId(voiceId);
    try {
      await mesmTts.preloadVoice(voiceId);
      const ids = await mesmTts.getCachedVoiceIds();
      setCachedIds(new Set(ids));
      const spec = getMesmVoiceById(voiceId);
      showToast?.(`${spec.name} cached on this device.`);
    } catch (err: any) {
      showToast?.(err?.message || 'Could not cache voice locally.');
    } finally {
      setPreloadingId(null);
    }
  };

  const isBusy =
    engineStatus.phase === 'downloading' ||
    engineStatus.phase === 'loading' ||
    engineStatus.phase === 'synthesizing';

  return (
    <section
      id="settings-ai-voice"
      className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 divide-y divide-gray-100 dark:divide-gray-800"
    >
      {/* Header + Test Voice CTA */}
      <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <AudioLines className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            AI Voice &amp; SPEX Speech Engine
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Real-time neural speech generated privately in your browser via WebAssembly — zero server audio calls.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={isPreviewPlaying ? 'outline' : 'default'}
            size="sm"
            onClick={() => handlePreviewVoice(voiceSettings.voiceId)}
            className="text-xs whitespace-nowrap gap-1.5"
          >
            {isPreviewPlaying ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Preview
              </>
            ) : isBusy ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Preparing…
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                Test {activeVoice.name}
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Engine & Pace Row */}
      <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="space-y-2">
          <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
            Speech Synthesis Engine
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => updateVoiceSettings({ engine: 'mesm-tts' })}
              className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                voiceSettings.engine === 'mesm-tts'
                  ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-900 dark:text-indigo-200'
                  : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800/60'
              }`}
            >
              <p className="text-xs font-semibold">On-Device WASM</p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                mesm-tts · 10 neural voices
              </p>
            </button>

            <button
              type="button"
              onClick={() => updateVoiceSettings({ engine: 'browser' })}
              className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                voiceSettings.engine === 'browser'
                  ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-900 dark:text-indigo-200'
                  : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800/60'
              }`}
            >
              <p className="text-xs font-semibold">System Voice</p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                OS SpeechSynthesis fallback
              </p>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="voice-pace-slider"
              className="text-xs font-medium text-gray-700 dark:text-gray-300"
            >
              Speaking Pace
            </label>
            <span className="text-xs font-mono font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
              {voiceSettings.speed.toFixed(2)}x
            </span>
          </div>
          <input
            id="voice-pace-slider"
            type="range"
            min="0.7"
            max="1.4"
            step="0.05"
            value={voiceSettings.speed}
            onChange={(e) => updateVoiceSettings({ speed: Number(e.target.value) })}
            className="w-full accent-indigo-600 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[11px] text-gray-400 dark:text-gray-500">
            <span>0.70x Measured</span>
            <span>1.05x Crisp</span>
            <span>1.40x Rapid</span>
          </div>
        </div>
      </div>

      {/* Voice Selector Grid (All 10 mesm-tts Voices) */}
      {voiceSettings.engine === 'mesm-tts' && (
        <div className="p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-gray-900 dark:text-white">
                Select Neural Voice ({MESM_VOICES.length} English Voices · 2.3–6.9 MB)
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                {engineStatus.progressText
                  ? engineStatus.progressText
                  : lastPreviewMetrics
                  ? `Last synthesis: first audio in ${Math.round(lastPreviewMetrics.firstAudioMs)} ms (${lastPreviewMetrics.audioSeconds.toFixed(1)}s clip)`
                  : 'Voices download once and stay cached locally in your browser.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {MESM_VOICES.map((voice) => {
              const isSelected = voiceSettings.voiceId === voice.id;
              const isCached = cachedIds.has(voice.id);
              const isPreloading = preloadingId === voice.id;
              const sizeMb = (voice.bytes / 1_000_000).toFixed(1);

              return (
                <div
                  key={voice.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectVoice(voice.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectVoice(voice.id);
                    }
                  }}
                  aria-pressed={isSelected}
                  className={`rounded-lg border p-3 transition-colors cursor-pointer flex flex-col justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
                      : 'border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 bg-white dark:bg-gray-900'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                          {voice.name}
                        </span>
                        <span className="text-[10px] font-medium uppercase text-gray-500 dark:text-gray-400">
                          {voice.accent} · {voice.gender === 'male' ? 'M' : 'F'}
                        </span>
                      </div>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                    </div>

                    <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 mt-0.5">
                      {voice.tag}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 leading-snug line-clamp-2">
                      {voice.about}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100 dark:border-gray-800/80 text-[10px]">
                    <span className="font-mono text-gray-500 dark:text-gray-400 tabular-nums">
                      {isCached ? `Cached · ${sizeMb} MB` : `${sizeMb} MB`}
                    </span>

                    <div className="flex items-center gap-1.5">
                      {!isCached && (
                        <button
                          type="button"
                          onClick={(e) => handlePreloadVoice(e, voice.id)}
                          disabled={Boolean(preloadingId)}
                          className="inline-flex items-center gap-1 font-medium text-gray-600 dark:text-gray-300 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                          title={`Download & cache ${voice.name}`}
                        >
                          {isPreloading ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Download className="h-3 w-3" />
                          )}
                          Cache
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePreviewVoice(voice.id);
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        <Volume2 className="h-3 w-3" />
                        Hear
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Floating SPEX & AI Voice Behavior Toggles */}
      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        <div className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              Floating SPEX Reads Facts Aloud
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              When the floating SPEX companion surfaces a financial fact or signal bubble, it speaks the insight automatically.
            </p>
          </div>
          <button
            type="button"
            id="spex-speak-facts-toggle"
            role="switch"
            aria-checked={voiceSettings.spexSpeakFacts}
            aria-label="Toggle floating SPEX fact narration"
            onClick={() => {
              const next = !voiceSettings.spexSpeakFacts;
              updateVoiceSettings({ spexSpeakFacts: next });
              if (!next) stopAllSpeech();
              showToast?.(
                next
                  ? 'Floating SPEX will now read facts aloud.'
                  : 'Floating SPEX fact narration muted.',
              );
            }}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
              voiceSettings.spexSpeakFacts ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                voiceSettings.spexSpeakFacts ? 'translate-x-4.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        {voiceSettings.spexSpeakFacts && (
          <div className="px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 bg-gray-50/60 dark:bg-gray-800/30">
            <div>
              <p className="text-xs font-medium text-gray-800 dark:text-gray-200">
                SPEX Fact Narration Detail
              </p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Choose full explanations or quick headline readouts.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 p-0.5 bg-white dark:bg-gray-900">
              {(['full', 'concise'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateVoiceSettings({ spexFactSpeakDetail: mode })}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    voiceSettings.spexFactSpeakDetail === mode
                      ? 'bg-indigo-600 text-white'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {mode === 'full' ? 'Full Fact' : 'Headline Only'}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              SPEX Tab &amp; Budget Alert Briefings
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Speak short status lines when floating SPEX shows critical alerts or tab hints.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={voiceSettings.spexSpeakAlerts}
            aria-label="Toggle SPEX alert briefings"
            onClick={() =>
              updateVoiceSettings({ spexSpeakAlerts: !voiceSettings.spexSpeakAlerts })
            }
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
              voiceSettings.spexSpeakAlerts ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                voiceSettings.spexSpeakAlerts ? 'translate-x-4.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              Auto-Read AI Chat Responses
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Automatically speak every new SPEX reply in the AI Chat tab using {activeVoice.name}.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={voiceSettings.autoSpeakAiReplies}
            aria-label="Toggle auto-read AI chat responses"
            onClick={() =>
              updateVoiceSettings({ autoSpeakAiReplies: !voiceSettings.autoSpeakAiReplies })
            }
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
              voiceSettings.autoSpeakAiReplies ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                voiceSettings.autoSpeakAiReplies ? 'translate-x-4.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              Use On-Device Voice in Live Voice Mode
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Speak Live Voice turns in real time with {activeVoice.name} whenever streaming transcripts arrive.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={voiceSettings.preferLocalLiveVoice}
            aria-label="Toggle on-device voice in live voice mode"
            onClick={() =>
              updateVoiceSettings({
                preferLocalLiveVoice: !voiceSettings.preferLocalLiveVoice,
              })
            }
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
              voiceSettings.preferLocalLiveVoice ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                voiceSettings.preferLocalLiveVoice ? 'translate-x-4.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              Withhold Monetary Figures in Privacy Mode
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Prevent SPEX from reading exact dirham balances aloud while Privacy Mode is active.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={voiceSettings.respectPrivacyMode}
            aria-label="Toggle privacy mode speech masking"
            onClick={() =>
              updateVoiceSettings({
                respectPrivacyMode: !voiceSettings.respectPrivacyMode,
              })
            }
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
              voiceSettings.respectPrivacyMode ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                voiceSettings.respectPrivacyMode ? 'translate-x-4.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </div>
    </section>
  );
};
