import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { flushOfflineOutbox } from './offlineOutbox';
import { getApiAccessToken } from '../services/api/apiClient';

interface TrueSpendSecurityPlugin {
  getSecurityStatus(): Promise<{
    screenPrivacyEnabled: boolean;
    biometricLockEnabled: boolean;
    deviceSecure: boolean;
    apiLevel: number;
  }>;
  setScreenPrivacy(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  setBiometricLockEnabled(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  authenticateBiometric(options?: { title?: string; subtitle?: string }): Promise<{
    authenticated: boolean;
    reason?: string;
  }>;
  openAppSettings(): Promise<{ opened: boolean; reason?: string }>;
}

const TrueSpendSecurity = registerPlugin<TrueSpendSecurityPlugin>('TrueSpendSecurity');

const STORAGE_KEY_API_BASE = 'truespend_capacitor_api_base_url';
const STORAGE_KEY_SCREEN_PRIVACY = 'truespend_native_screen_privacy';
const STORAGE_KEY_BIOMETRIC_LOCK = 'truespend_native_biometric_lock';
const DEFAULT_CLOUD_API_URL =
  import.meta.env?.VITE_API_BASE_URL ||
  'https://true-spend-ggl.vercel.app';

export function isNativePlatform(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
    if (typeof window !== 'undefined') {
      if ((window as any).AndroidBridge) return true;
      if (window.location.hostname === 'localhost' && !window.location.port) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getPlatformName(): string {
  try {
    const capPlatform = Capacitor.getPlatform();
    if (capPlatform && capPlatform !== 'web') return capPlatform;
    if (typeof window !== 'undefined') {
      if ((window as any).AndroidBridge) return 'android';
      if (window.location.hostname === 'localhost' && !window.location.port && /android/i.test(navigator.userAgent)) {
        return 'android';
      }
    }
    return capPlatform || 'web';
  } catch {
    return 'web';
  }
}

export function getCapacitorApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_API_BASE);
    if (saved && saved.trim()) {
      return saved.trim().replace(/\/+$/, '');
    }
  } catch {}
  return DEFAULT_CLOUD_API_URL.replace(/\/+$/, '');
}

export function getApiUrl(path: string): string {
  if (!path.startsWith('/api')) return path;
  return isNativePlatform() ? `${getCapacitorApiBaseUrl()}${path}` : path;
}

export function getWebSocketUrl(
  path: string,
  ticketOrToken?: string | null,
  paramName: 'ticket' | 'token' = 'ticket'
): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  let baseWsUrl: string;

  const customBase =
    typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_API_BASE) : null;
  if (isNativePlatform() || (customBase && customBase.trim())) {
    const httpBase = getCapacitorApiBaseUrl();
    baseWsUrl = httpBase.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  } else if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    baseWsUrl = `${proto}//${window.location.host}`;
  } else {
    baseWsUrl = 'ws://localhost:3000';
  }

  const sep = cleanPath.includes('?') ? '&' : '?';
  return ticketOrToken
    ? `${baseWsUrl}${cleanPath}${sep}${paramName}=${encodeURIComponent(ticketOrToken)}`
    : `${baseWsUrl}${cleanPath}`;
}

export function setCapacitorApiBaseUrl(url: string): void {
  try {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (!cleaned) {
      localStorage.removeItem(STORAGE_KEY_API_BASE);
    } else {
      localStorage.setItem(STORAGE_KEY_API_BASE, cleaned);
    }
  } catch {}
}

export async function openNativeAppSettings(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  try {
    const res = await TrueSpendSecurity.openAppSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function triggerNativeHaptic(style: 'light' | 'medium' | 'heavy' = 'light') {
  if (!isNativePlatform()) return;
  try {
    const impact =
      style === 'heavy'
        ? ImpactStyle.Heavy
        : style === 'medium'
        ? ImpactStyle.Medium
        : ImpactStyle.Light;
    await Haptics.impact({ style: impact });
  } catch {}
}

export async function syncNativeStatusBar(isDark: boolean, bgColor?: string) {
  if (!isNativePlatform()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    if (bgColor) {
      await StatusBar.setBackgroundColor({ color: bgColor });
    }
  } catch {}
}

export interface NativeSecurityPrefs {
  screenPrivacyEnabled: boolean;
  biometricLockEnabled: boolean;
  deviceSecure: boolean;
  nativeSupported: boolean;
}

export async function getNativeSecurityPrefs(): Promise<NativeSecurityPrefs> {
  const localPrivacy = (() => {
    try {
      return localStorage.getItem(STORAGE_KEY_SCREEN_PRIVACY) === 'true';
    } catch {
      return false;
    }
  })();
  const localBiometric = (() => {
    try {
      return localStorage.getItem(STORAGE_KEY_BIOMETRIC_LOCK) === 'true';
    } catch {
      return false;
    }
  })();

  if (!isNativePlatform()) {
    return {
      screenPrivacyEnabled: localPrivacy,
      biometricLockEnabled: localBiometric,
      deviceSecure: false,
      nativeSupported: false,
    };
  }

  try {
    const status = await TrueSpendSecurity.getSecurityStatus();
    return {
      screenPrivacyEnabled: Boolean(status?.screenPrivacyEnabled),
      biometricLockEnabled: Boolean(status?.biometricLockEnabled),
      deviceSecure: Boolean(status?.deviceSecure),
      nativeSupported: true,
    };
  } catch {
    return {
      screenPrivacyEnabled: localPrivacy,
      biometricLockEnabled: localBiometric,
      deviceSecure: false,
      nativeSupported: true,
    };
  }
}

export async function setNativeScreenPrivacy(enabled: boolean): Promise<boolean> {
  try {
    localStorage.setItem(STORAGE_KEY_SCREEN_PRIVACY, enabled ? 'true' : 'false');
  } catch {}
  if (!isNativePlatform()) return enabled;
  try {
    const res = await TrueSpendSecurity.setScreenPrivacy({ enabled });
    return Boolean(res?.enabled);
  } catch {
    return enabled;
  }
}

export async function setNativeBiometricLockEnabled(enabled: boolean): Promise<boolean> {
  try {
    localStorage.setItem(STORAGE_KEY_BIOMETRIC_LOCK, enabled ? 'true' : 'false');
  } catch {}
  if (!isNativePlatform()) return enabled;
  try {
    const res = await TrueSpendSecurity.setBiometricLockEnabled({ enabled });
    return Boolean(res?.enabled);
  } catch {
    return enabled;
  }
}

export async function promptNativeBiometricUnlock(
  title = 'Unlock TrueSpend',
  subtitle = 'Verify your identity to access your finances'
): Promise<{ authenticated: boolean; reason?: string }> {
  if (!isNativePlatform()) {
    return { authenticated: false, reason: 'WEB_ENVIRONMENT' };
  }
  try {
    return await TrueSpendSecurity.authenticateBiometric({ title, subtitle });
  } catch (err: any) {
    return { authenticated: false, reason: err?.message || 'BIOMETRIC_ERROR' };
  }
}

let fetchInterceptorInstalled = false;

/**
 * Installs a transparent fetch interceptor so relative `/api/*` requests inside
 * the Capacitor Android WebView (`https://localhost`) automatically route to the
 * configured TrueSpend backend server URL.
 */
function installNativeApiFetchInterceptor() {
  if (fetchInterceptorInstalled || typeof window === 'undefined') return;
  fetchInterceptorInstalled = true;

  // On standard web with no custom API base URL, relative /api/* paths work natively without overriding window.fetch
  const native = isNativePlatform();
  let customBase: string | null = null;
  try {
    customBase = localStorage.getItem(STORAGE_KEY_API_BASE);
  } catch {}
  if (!native && !(customBase && customBase.trim())) {
    return;
  }

  const originalFetch = window.fetch.bind(window);
  const interceptedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const isNative = isNativePlatform();
    let activeCustomBase: string | null = null;
    try {
      activeCustomBase = localStorage.getItem(STORAGE_KEY_API_BASE);
    } catch {}

    // Rewrite relative `/api/...` calls when running natively on Android/iOS or when a custom API server is set
    if (isNative || (activeCustomBase && activeCustomBase.trim())) {
      const baseUrl = getCapacitorApiBaseUrl();
      if (typeof input === 'string' && input.startsWith('/api')) {
        const targetUrl = getApiUrl(input);
        return originalFetch(targetUrl, {
          ...init,
          credentials: init?.credentials ?? 'include',
        });
      }
      if (input instanceof URL && input.pathname.startsWith('/api') && input.hostname === 'localhost') {
        const targetUrl = `${baseUrl}${input.pathname}${input.search}`;
        return originalFetch(targetUrl, {
          ...init,
          credentials: init?.credentials ?? 'include',
        });
      }
    }

    return originalFetch(input, init);
  };

  try {
    window.fetch = interceptedFetch as typeof window.fetch;
  } catch {
    try {
      Object.defineProperty(window, 'fetch', {
        value: interceptedFetch,
        configurable: true,
        writable: true,
      });
    } catch {
      // Environment enforces read-only non-configurable window.fetch; callers use getApiUrl() directly
    }
  }
}

export async function initCapacitorBridge(): Promise<void> {
  installNativeApiFetchInterceptor();

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      void Promise.all([
        import('../services/api/apiClient'),
        import('./offlineOutbox'),
      ])
        .then(([{ getApiAccessToken }, { flushOfflineOutbox }]) => {
          return flushOfflineOutbox(getApiAccessToken());
        })
        .catch(() => {});
    });
  }

  if (!isNativePlatform()) return;

  const platform = getPlatformName();
  document.documentElement.classList.add('capacitor-native', `capacitor-${platform}`);

  try {
    const isDark = document.documentElement.classList.contains('dark');
    await syncNativeStatusBar(isDark, isDark ? '#0A0D14' : '#FFFFFF');
  } catch {}

  try {
    const { initBankNotificationCapture } = await import('./bankNotificationCapture');
    await initBankNotificationCapture();
  } catch {}

  try {
    const { initAndroidWidgetsBridge } = await import('./androidWidgets');
    await initAndroidWidgetsBridge();
  } catch {}

  try {
    const prefs = await getNativeSecurityPrefs();
    if (prefs.screenPrivacyEnabled) {
      await setNativeScreenPrivacy(true);
    }
  } catch {}

  try {
    await SplashScreen.hide();
  } catch {}

  try {
    let lastBackgroundAt = 0;
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        lastBackgroundAt = Date.now();
        return;
      }
      if (lastBackgroundAt > 0 && Date.now() - lastBackgroundAt >= 15_000) {
        void getNativeSecurityPrefs().then((prefs) => {
          if (prefs.biometricLockEnabled && prefs.deviceSecure) {
            void promptNativeBiometricUnlock();
          }
        });
      }
    });
  } catch {}

  try {
    CapApp.addListener('backButton', ({ canGoBack }) => {
      if (typeof document !== 'undefined' && document.querySelector('[data-camera-modal-open="true"]')) {
        window.dispatchEvent(new CustomEvent('truespend:closeCameraModal'));
        return;
      }
      if (canGoBack && window.history.length > 1) {
        window.history.back();
      } else {
        CapApp.minimizeApp();
      }
    });
  } catch {}
}
