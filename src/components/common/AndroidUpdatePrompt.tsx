import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { isNativePlatform } from '../../lib/capacitorBridge';
import {
  checkCanInstallPackages,
  checkForAndroidUpdate,
  dismissUpdateTag,
  downloadAndInstallAndroidUpdate,
  formatApkBytes,
  isAutoUpdateCheckEnabled,
  openInstallPermissionSettings,
  type InstalledAppInfo,
  type UpdateDownloadProgress,
} from '../../lib/appUpdater';
import type { AndroidRelease } from '../../lib/androidRelease';

type PromptPhase = 'prompt' | 'permission' | 'downloading' | 'launched' | 'error';

const RESUME_CHECK_COOLDOWN_MS = 30 * 60 * 1000;

export const AndroidUpdatePrompt: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [phase, setPhase] = useState<PromptPhase>('prompt');
  const [installed, setInstalled] = useState<InstalledAppInfo | null>(null);
  const [latest, setLatest] = useState<AndroidRelease | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lastCheckedRef = useRef<number>(0);
  const waitingForPermissionRef = useRef<boolean>(false);

  const runSilentCheck = useCallback(async () => {
    if (!isNativePlatform() || !isAutoUpdateCheckEnabled()) return;
    const now = Date.now();
    if (now - lastCheckedRef.current < RESUME_CHECK_COOLDOWN_MS && lastCheckedRef.current > 0) {
      return;
    }
    lastCheckedRef.current = now;
    const result = await checkForAndroidUpdate();
    if (result.supported && result.updateAvailable && !result.dismissed && result.latest) {
      setInstalled(result.installed);
      setLatest(result.latest);
      setPhase('prompt');
      setErrorMsg(null);
      setIsOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!isNativePlatform()) return;
    const timer = window.setTimeout(() => {
      runSilentCheck().catch(() => {});
    }, 2500);

    const handleResume = () => {
      if (waitingForPermissionRef.current) {
        checkCanInstallPackages()
          .then((allowed) => {
            if (allowed) {
              waitingForPermissionRef.current = false;
              setPhase('prompt');
              setErrorMsg(null);
            }
          })
          .catch(() => {});
        return;
      }
      runSilentCheck().catch(() => {});
    };

    window.addEventListener('focus', handleResume);
    document.addEventListener('resume', handleResume);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('resume', handleResume);
    };
  }, [runSilentCheck]);

  const handleStartUpdate = async () => {
    if (!latest) return;
    setErrorMsg(null);
    setProgress({ stage: 'starting', percent: 0, downloadedBytes: 0, totalBytes: latest.sizeBytes || -1 });
    setPhase('downloading');

    try {
      const result = await downloadAndInstallAndroidUpdate(latest, (p) => {
        setProgress(p);
      });
      if (result.status === 'PERMISSION_REQUIRED') {
        waitingForPermissionRef.current = true;
        setPhase('permission');
        return;
      }
      setPhase('launched');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to download update.');
      setPhase('error');
    }
  };

  const handleNotNow = () => {
    if (latest?.tagName) {
      dismissUpdateTag(latest.tagName);
    }
    setIsOpen(false);
  };

  if (!isOpen || !latest) return null;

  const sizeLabel = formatApkBytes(latest.sizeBytes);
  const progressPercent = progress && progress.percent >= 0 ? progress.percent : null;
  const downloadedLabel =
    progress && progress.downloadedBytes > 0 ? formatApkBytes(progress.downloadedBytes) : null;
  const totalLabel =
    progress && progress.totalBytes > 0 ? formatApkBytes(progress.totalBytes) : sizeLabel;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="android-update-title"
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-2xl overflow-hidden">
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <span className="h-1 w-10 rounded-full bg-gray-300 dark:bg-gray-700" aria-hidden="true" />
        </div>

        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 border-b border-gray-100 dark:border-gray-800">
          <div className="min-w-0 space-y-1">
            <h2
              id="android-update-title"
              className="text-base font-semibold text-gray-900 dark:text-white tracking-tight"
            >
              Update Available — v{latest.versionName}
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
              Installed v{installed?.versionName || '1.0'}
              <span aria-hidden="true"> · </span>
              New v{latest.versionName}
              {sizeLabel ? (
                <>
                  <span aria-hidden="true"> · </span>
                  {sizeLabel}
                </>
              ) : null}
            </p>
          </div>
          {phase !== 'downloading' && (
            <button
              type="button"
              onClick={handleNotNow}
              aria-label="Close update dialog"
              className="min-h-[40px] min-w-[40px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {phase === 'prompt' && (
            <>
              <p className="text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
                A newer version of TrueSpend is ready. Would you like to update now?
              </p>

              <div className="flex items-start gap-2.5 rounded-xl bg-gray-50 dark:bg-gray-800/60 p-3 text-xs text-gray-600 dark:text-gray-300">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Installs smoothly in-place without uninstalling — your login, budgets, and bank
                  notification listener rules stay intact.
                </span>
              </div>

              {latest.releaseNotes && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    What&apos;s new
                  </p>
                  <div className="max-h-28 overflow-y-auto rounded-lg border border-gray-100 dark:border-gray-800 p-2.5 text-xs text-gray-600 dark:text-gray-300 whitespace-pre-line leading-relaxed">
                    {latest.releaseNotes}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <Button
                  type="button"
                  onClick={handleStartUpdate}
                  className="h-11 text-xs font-semibold whitespace-nowrap gap-1.5 justify-center sm:order-2"
                >
                  <Download className="h-4 w-4 shrink-0" />
                  Update Now
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleNotNow}
                  className="h-11 text-xs font-medium whitespace-nowrap justify-center sm:order-1"
                >
                  Not Now
                </Button>
              </div>
            </>
          )}

          {phase === 'permission' && (
            <>
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-gray-900 dark:text-white">
                  One-time Android permission needed
                </p>
                <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                  Allow TrueSpend to install app updates in Android Settings, then return here and
                  tap I Enabled It. You only need to allow this once.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5">
                <Button
                  type="button"
                  onClick={() => openInstallPermissionSettings().catch(() => {})}
                  className="h-11 text-xs font-semibold whitespace-nowrap gap-1.5 justify-center"
                >
                  <Settings2 className="h-4 w-4 shrink-0" />
                  Allow TrueSpend Updates
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleStartUpdate}
                    className="h-11 text-xs whitespace-nowrap justify-center"
                  >
                    I Enabled It
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleNotNow}
                    className="h-11 text-xs whitespace-nowrap justify-center"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </>
          )}

          {phase === 'downloading' && (
            <div className="space-y-3 py-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
                  {progress?.stage === 'verifying'
                    ? 'Verifying package integrity...'
                    : progress?.stage === 'installing'
                    ? 'Opening Android updater...'
                    : 'Downloading update...'}
                </span>
                <span className="font-mono tabular-nums text-gray-600 dark:text-gray-300">
                  {progressPercent !== null ? `${progressPercent}%` : '…'}
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 dark:bg-indigo-500 transition-[width] duration-200 ease-out"
                  style={{ width: `${Math.max(4, progressPercent ?? 15)}%` }}
                />
              </div>

              <p className="text-[11px] text-gray-500 dark:text-gray-400 font-mono tabular-nums">
                {downloadedLabel && totalLabel
                  ? `${downloadedLabel} / ${totalLabel}`
                  : 'Preparing download...'}
              </p>
            </div>
          )}

          {phase === 'launched' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 text-sm text-gray-800 dark:text-gray-100">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-medium">Android installer opened</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                    Tap <strong>Update</strong> on the Android confirmation prompt to finish
                    updating TrueSpend in-place.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsOpen(false)}
                className="w-full h-11 text-xs font-medium"
              >
                Done
              </Button>
            </div>
          )}

          {phase === 'error' && (
            <div className="space-y-3">
              <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                {errorMsg || 'Could not complete the in-app update.'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  type="button"
                  onClick={handleStartUpdate}
                  className="h-11 text-xs font-semibold whitespace-nowrap justify-center"
                >
                  Try Again
                </Button>
                <a
                  href={latest.directApkUrl || latest.apkUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 h-11 px-3 rounded-lg border border-gray-200 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Browser Download
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
