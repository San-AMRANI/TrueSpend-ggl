import { useCallback, useEffect, useState } from 'react';
import {
  loadVoiceSettings,
  saveVoiceSettings,
  VOICE_SETTINGS_EVENT,
  VOICE_SETTINGS_STORAGE_KEY,
  type VoiceSettings,
} from '../lib/voiceSettings';

export function useVoiceSettings() {
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => loadVoiceSettings());

  useEffect(() => {
    const sync = () => {
      setVoiceSettings(loadVoiceSettings());
    };
    const onCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent<VoiceSettings>).detail;
      if (detail) {
        setVoiceSettings(detail);
      } else {
        sync();
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === VOICE_SETTINGS_STORAGE_KEY) {
        sync();
      }
    };

    window.addEventListener(VOICE_SETTINGS_EVENT, onCustomEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(VOICE_SETTINGS_EVENT, onCustomEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const updateVoiceSettings = useCallback((patch: Partial<VoiceSettings>) => {
    const updated = saveVoiceSettings(patch);
    setVoiceSettings(updated);
    return updated;
  }, []);

  return { voiceSettings, updateVoiceSettings };
}
