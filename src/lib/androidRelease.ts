const GITHUB_REPOSITORY = 'San-AMRANI/TrueSpend-ggl';
const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_REPOSITORY}/releases/latest`;
const STABLE_APK_URL = `https://github.com/${GITHUB_REPOSITORY}/releases/latest/download/TrueSpend.apk`;

export interface AndroidRelease {
  tagName: string;
  name: string;
  versionName: string;
  versionCode: number;
  publishedAt: string;
  releaseUrl: string;
  apkUrl: string;
  directApkUrl: string;
  sizeBytes: number | null;
  releaseNotes: string;
}

export interface ParsedAndroidVersion {
  versionName: string;
  versionCode: number;
  major: number;
  minor: number;
  patch: number;
}

export function parseReleaseVersion(tagOrVersion: string): ParsedAndroidVersion {
  const cleaned = String(tagOrVersion || '')
    .trim()
    .replace(/^android[-_]?/i, '')
    .replace(/^v/i, '');

  const match = cleaned.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) {
    return { versionName: cleaned || '0.0.0', versionCode: 0, major: 0, minor: 0, patch: 0 };
  }

  const major = Number(match[1] || 0);
  const minor = Number(match[2] || 0);
  const patch = Number(match[3] || 0);
  const versionName = `${major}.${minor}.${patch}`;
  const versionCode = major === 1 && minor === 0 ? patch : major * 10000 + minor * 100 + patch;
  return { versionName, versionCode, major, minor, patch };
}

export function isNewerAndroidVersion(
  installed: { versionCode?: number; versionName?: string },
  latest: { versionCode?: number; versionName?: string; tagName?: string }
): boolean {
  const parsedLatest = parseReleaseVersion(latest.versionName || latest.tagName || '');
  const latestCode = latest.versionCode && latest.versionCode > 0 ? latest.versionCode : parsedLatest.versionCode;
  const installedCode = Number(installed.versionCode || 0);

  if (installedCode > 0 && latestCode > 0) {
    if (latestCode !== installedCode) {
      return latestCode > installedCode;
    }
  }

  const parsedInstalled = parseReleaseVersion(installed.versionName || '');
  if (parsedLatest.major !== parsedInstalled.major) return parsedLatest.major > parsedInstalled.major;
  if (parsedLatest.minor !== parsedInstalled.minor) return parsedLatest.minor > parsedInstalled.minor;
  return parsedLatest.patch > parsedInstalled.patch;
}

export function getLatestAndroidApkUrl(): string {
  return import.meta.env.VITE_ANDROID_APK_URL || STABLE_APK_URL;
}

export async function fetchLatestAndroidRelease(): Promise<AndroidRelease | null> {
  try {
    const response = await fetch(LATEST_RELEASE_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const release = await response.json();
    const apkAsset = Array.isArray(release.assets)
      ? release.assets.find((asset: { name?: string }) => asset.name?.toLowerCase().endsWith('.apk'))
      : null;

    const tagName = String(release.tag_name || 'latest');
    const parsed = parseReleaseVersion(tagName);
    const directApkUrl = apkAsset?.browser_download_url || STABLE_APK_URL;

    return {
      tagName,
      name: release.name || tagName || 'Latest Android release',
      versionName: parsed.versionName,
      versionCode: parsed.versionCode,
      publishedAt: release.published_at || release.created_at || '',
      releaseUrl: release.html_url || `https://github.com/${GITHUB_REPOSITORY}/releases`,
      apkUrl: import.meta.env.VITE_ANDROID_APK_URL || directApkUrl,
      directApkUrl,
      sizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
      releaseNotes: typeof release.body === 'string' ? release.body.trim() : '',
    };
  } catch {
    return null;
  }
}
