import { registerPlugin } from '@capacitor/core';
import { isNativePlatform } from './capacitorBridge';
import {
  fetchLatestAndroidRelease,
  isNewerAndroidVersion,
  type AndroidRelease,
} from './androidRelease';

export interface InstalledAppInfo {
  packageName: string;
  versionName: string;
  versionCode: number;
  canInstallPackages: boolean;
}

export interface UpdateDownloadProgress {
  stage: 'starting' | 'downloading' | 'verifying' | 'installing' | 'error';
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
}

export interface DownloadInstallResult {
  status: 'INSTALL_LAUNCHED' | 'PERMISSION_REQUIRED';
  apkVersionCode?: number;
  apkVersionName?: string;
}

interface AppUpdaterPlugin {
  getInstalledAppInfo(): Promise<InstalledAppInfo>;
  canInstallPackages(): Promise<{ allowed: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  downloadAndInstallUpdate(options: {
    apkUrl: string;
    versionName?: string;
  }): Promise<DownloadInstallResult>;
  addListener(
    eventName: 'updateDownloadProgress',
    listenerFunc: (progress: UpdateDownloadProgress) => void
  ): Promise<{ remove(): Promise<void> }>;
}

const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

const STORAGE_KEY_AUTO_CHECK = 'truespend_android_auto_update_check';
const STORAGE_KEY_DISMISSED_TAG = 'truespend_android_dismissed_update_tag';

export interface AndroidUpdateCheckResult {
  supported: boolean;
  updateAvailable: boolean;
  dismissed: boolean;
  installed: InstalledAppInfo | null;
  latest: AndroidRelease | null;
}

export function isAutoUpdateCheckEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AUTO_CHECK);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoUpdateCheckEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY_AUTO_CHECK, enabled ? 'true' : 'false');
  } catch {}
}

export function getDismissedUpdateTag(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY_DISMISSED_TAG);
  } catch {
    return null;
  }
}

export function dismissUpdateTag(tagName: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_DISMISSED_TAG, tagName);
  } catch {}
}

export function clearDismissedUpdateTag(): void {
  try {
    localStorage.removeItem(STORAGE_KEY_DISMISSED_TAG);
  } catch {}
}

export function formatApkBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export async function getInstalledAndroidInfo(): Promise<InstalledAppInfo | null> {
  if (!isNativePlatform()) return null;
  try {
    return await AppUpdater.getInstalledAppInfo();
  } catch {
    return null;
  }
}

export async function checkCanInstallPackages(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  try {
    const res = await AppUpdater.canInstallPackages();
    return Boolean(res.allowed);
  } catch {
    return false;
  }
}

export async function openInstallPermissionSettings(): Promise<void> {
  if (!isNativePlatform()) return;
  await AppUpdater.openInstallPermissionSettings();
}

export async function checkForAndroidUpdate(options?: {
  ignoreDismissed?: boolean;
}): Promise<AndroidUpdateCheckResult> {
  const [installed, latest] = await Promise.all([
    getInstalledAndroidInfo(),
    fetchLatestAndroidRelease(),
  ]);

  if (!isNativePlatform() || !installed) {
    return {
      supported: false,
      updateAvailable: false,
      dismissed: false,
      installed: null,
      latest,
    };
  }

  if (!latest) {
    return {
      supported: true,
      updateAvailable: false,
      dismissed: false,
      installed,
      latest: null,
    };
  }

  const newer = isNewerAndroidVersion(installed, latest);
  const dismissedTag = getDismissedUpdateTag();
  const dismissed = !options?.ignoreDismissed && Boolean(dismissedTag && dismissedTag === latest.tagName);

  return {
    supported: true,
    updateAvailable: newer,
    dismissed,
    installed,
    latest,
  };
}

export async function downloadAndInstallAndroidUpdate(
  release: AndroidRelease,
  onProgress?: (progress: UpdateDownloadProgress) => void
): Promise<DownloadInstallResult> {
  if (!isNativePlatform()) {
    throw new Error('In-app APK updates are only available inside the Android app.');
  }

  let listenerHandle: { remove(): Promise<void> } | null = null;
  try {
    if (onProgress) {
      listenerHandle = await AppUpdater.addListener('updateDownloadProgress', onProgress);
    }
    return await AppUpdater.downloadAndInstallUpdate({
      apkUrl: release.directApkUrl || release.apkUrl,
      versionName: release.versionName,
    });
  } finally {
    if (listenerHandle) {
      await listenerHandle.remove().catch(() => {});
    }
  }
}
