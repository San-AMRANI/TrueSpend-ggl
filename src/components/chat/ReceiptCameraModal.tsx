import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  RotateCw,
  Send,
  Settings,
  ShieldCheck,
  SwitchCamera,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import {
  captureVideoFrameToBlob,
  classifyCameraError,
  openCameraStreamWithFallback,
  rotateImageBlob90,
  type CameraFacingMode,
  type ClassifiedCameraError,
} from '../../lib/cameraCapture';
import {
  getPlatformName,
  isNativePlatform,
  openNativeAppSettings,
  triggerNativeHaptic,
} from '../../lib/capacitorBridge';

interface ReceiptCameraModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (blob: Blob, mode: 'attach' | 'send') => Promise<void> | void;
  onPickFromGallery?: () => void;
}

export const ReceiptCameraModal: React.FC<ReceiptCameraModalProps> = ({
  open,
  onClose,
  onCapture,
  onPickFromGallery,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountIdRef = useRef(0);

  const [facingMode, setFacingMode] = useState<CameraFacingMode>('environment');
  const [isStarting, setIsStarting] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<ClassifiedCameraError | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [canSwitchCamera, setCanSwitchCamera] = useState(true);
  const [shutterFlash, setShutterFlash] = useState(false);

  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRotating, setIsRotating] = useState(false);

  const isNativeAndroid = isNativePlatform() && getPlatformName() === 'android';

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const clearCapturedPreview = useCallback(() => {
    setCapturedBlob(null);
    setCapturedPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const startCamera = useCallback(
    async (targetFacing: CameraFacingMode) => {
      const requestId = ++mountIdRef.current;
      stopStream();
      setCameraError(null);
      setIsStarting(true);

      try {
        const stream = await openCameraStreamWithFallback(targetFacing);
        if (requestId !== mountIdRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        // Detect torch/flash support on the active video track (Android Chrome & Capacitor WebView)
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
              torch?: boolean;
            };
            setTorchSupported(Boolean(caps?.torch));
          } catch {
            setTorchSupported(false);
          }
        }

        // Check whether multiple cameras exist so Flip button is shown when useful
        if (navigator.mediaDevices?.enumerateDevices) {
          navigator.mediaDevices
            .enumerateDevices()
            .then((devices) => {
              const videoInputs = devices.filter((d) => d.kind === 'videoinput');
              if (videoInputs.length > 0) {
                setCanSwitchCamera(videoInputs.length > 1);
              }
            })
            .catch(() => {});
        }

        const attachToVideo = () => {
          if (requestId !== mountIdRef.current) return;
          const videoEl = videoRef.current;
          if (!videoEl) {
            requestAnimationFrame(attachToVideo);
            return;
          }
          videoEl.srcObject = stream;
          const playPromise = videoEl.play();
          if (playPromise && typeof playPromise.then === 'function') {
            playPromise
              .then(() => {
                if (requestId === mountIdRef.current) {
                  setCameraReady(true);
                }
              })
              .catch(() => {
                if (requestId === mountIdRef.current) {
                  setCameraReady(true);
                }
              });
          } else {
            setCameraReady(true);
          }
        };

        requestAnimationFrame(attachToVideo);
      } catch (err) {
        if (requestId !== mountIdRef.current) return;
        setCameraError(classifyCameraError(err, isNativeAndroid));
      } finally {
        if (requestId === mountIdRef.current) {
          setIsStarting(false);
        }
      }
    },
    [isNativeAndroid, stopStream],
  );

  // Start / stop live stream based on modal open state and whether we are reviewing a snapshot
  useEffect(() => {
    if (!open) {
      mountIdRef.current++;
      stopStream();
      clearCapturedPreview();
      setCameraError(null);
      setIsSubmitting(false);
      return;
    }

    if (!capturedBlob) {
      void startCamera(facingMode);
    }

    return () => {
      mountIdRef.current++;
      stopStream();
    };
  }, [open, facingMode, capturedBlob, startCamera, stopStream, clearCapturedPreview]);

  // Immediately release camera hardware if app/tab goes to background
  useEffect(() => {
    if (!open) return;
    const handleVisibility = () => {
      if (document.hidden) {
        stopStream();
      } else if (!capturedBlob) {
        void startCamera(facingMode);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [open, capturedBlob, facingMode, startCamera, stopStream]);

  // Support Escape key and Android hardware back button
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    const handleNativeBack = () => {
      if (!isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('truespend:closeCameraModal', handleNativeBack);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('truespend:closeCameraModal', handleNativeBack);
    };
  }, [open, isSubmitting, onClose]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleFlipCamera = () => {
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleSnap = async () => {
    const videoEl = videoRef.current;
    if (!videoEl || isStarting || !cameraReady) return;
    try {
      void triggerNativeHaptic('medium');
      setShutterFlash(true);
      window.setTimeout(() => setShutterFlash(false), 140);

      const blob = await captureVideoFrameToBlob(videoEl, {
        maxDimension: 1600,
        quality: 0.92,
      });

      // Turn off live camera immediately while user reviews the in-memory photo
      stopStream();

      const previewUrl = URL.createObjectURL(blob);
      setCapturedBlob(blob);
      setCapturedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return previewUrl;
      });
    } catch (err: any) {
      window.dispatchEvent(
        new CustomEvent('truespend:toast', {
          detail: {
            message: err?.message || 'Could not capture photo. Please try again.',
            type: 'error',
          },
        }),
      );
    }
  };

  const handleRotate = async () => {
    if (!capturedBlob || isRotating || isSubmitting) return;
    setIsRotating(true);
    try {
      const rotated = await rotateImageBlob90(capturedBlob);
      const nextUrl = URL.createObjectURL(rotated);
      setCapturedBlob(rotated);
      setCapturedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    } catch {
      // Keep original capture if rotation fails
    } finally {
      setIsRotating(false);
    }
  };

  const handleConfirmCapture = async (mode: 'attach' | 'send') => {
    if (!capturedBlob || isSubmitting) return;
    setIsSubmitting(true);
    try {
      void triggerNativeHaptic('light');
      await onCapture(capturedBlob, mode);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSwitchToGallery = () => {
    onClose();
    if (onPickFromGallery) {
      window.setTimeout(() => onPickFromGallery(), 60);
    }
  };

  if (!open) return null;

  return (
    <div
      data-camera-modal-open="true"
      data-testid="receipt-camera-modal"
      role="dialog"
      aria-modal="true"
      aria-label="In-app receipt camera"
      className="fixed inset-0 z-[100] bg-black text-white flex flex-col select-none"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3 bg-gradient-to-b from-black/85 via-black/60 to-transparent z-20">
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label="Close camera"
          className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer disabled:opacity-40"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-[11px] font-medium">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>In-app only · Not saved to gallery</span>
        </div>

        <div className="flex items-center gap-1.5">
          {!capturedBlob && torchSupported && (
            <button
              type="button"
              onClick={handleToggleTorch}
              aria-label={torchOn ? 'Turn off flash' : 'Turn on flash'}
              title={torchOn ? 'Flash On' : 'Flash Off'}
              className={`p-2 rounded-full transition-colors cursor-pointer ${
                torchOn
                  ? 'bg-amber-400 text-black'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {torchOn ? <Zap className="w-4 h-4" /> : <ZapOff className="w-4 h-4" />}
            </button>
          )}
          {!capturedBlob && canSwitchCamera && !cameraError && (
            <button
              type="button"
              onClick={handleFlipCamera}
              aria-label="Switch camera"
              title="Switch front/back camera"
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            >
              <SwitchCamera className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Viewfinder / Preview / Recovery Surface */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-black">
        {capturedPreviewUrl ? (
          /* Post-snap in-memory Review Mode */
          <div className="relative w-full h-full flex items-center justify-center p-4">
            <img
              src={capturedPreviewUrl}
              alt="Captured bill preview"
              data-testid="receipt-camera-preview-img"
              className="max-w-full max-h-full object-contain rounded-xl border border-white/15 shadow-2xl"
            />
            <button
              type="button"
              onClick={handleRotate}
              disabled={isRotating || isSubmitting}
              title="Rotate 90°"
              className="absolute top-4 right-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/90 border border-white/20 text-xs font-medium text-white backdrop-blur-sm transition-colors cursor-pointer disabled:opacity-40"
            >
              {isRotating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCw className="w-3.5 h-3.5" />
              )}
              Rotate
            </button>
          </div>
        ) : cameraError ? (
          /* Permission Denied / Hardware Fallback Surface */
          <div className="max-w-sm mx-auto px-6 py-8 text-center space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center">
              <Camera className="w-7 h-7 text-rose-300" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-white">{cameraError.title}</h3>
              <p className="text-xs text-gray-300 leading-relaxed">{cameraError.message}</p>
            </div>
            <div className="flex flex-col gap-2 pt-2">
              {cameraError.kind !== 'unsupported' && cameraError.kind !== 'insecure_context' && (
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  Try Camera Again
                </button>
              )}
              {cameraError.canOpenAppSettings && (
                <button
                  type="button"
                  onClick={() => void openNativeAppSettings()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4" />
                  Open App Permissions
                </button>
              )}
              {onPickFromGallery && (
                <button
                  type="button"
                  onClick={handleSwitchToGallery}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-white/20 hover:bg-white/10 text-gray-200 text-sm font-medium transition-colors cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4" />
                  Choose from Gallery / Files
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Live Camera Viewfinder */
          <>
            <video
              ref={videoRef}
              playsInline
              autoPlay
              muted
              className="w-full h-full object-cover"
            />

            {/* Subtle Receipt Alignment Frame */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-7 sm:p-12">
              <div className="relative w-full max-w-md aspect-[3/4] max-h-full">
                <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-white/80 rounded-tl-xl" />
                <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-white/80 rounded-tr-xl" />
                <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-white/80 rounded-bl-xl" />
                <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-white/80 rounded-br-xl" />
              </div>
            </div>

            {/* Warmup Loader */}
            {(isStarting || !cameraReady) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/75">
                <Loader2 className="w-7 h-7 animate-spin text-indigo-400" />
                <span className="text-xs text-gray-300">Opening camera…</span>
              </div>
            )}

            {/* Shutter Flash Feedback */}
            {shutterFlash && (
              <div className="pointer-events-none absolute inset-0 bg-white/80 transition-opacity duration-150" />
            )}
          </>
        )}
      </div>

      {/* Bottom Controls Dock */}
      <div className="px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black via-black/90 to-black/60 z-20">
        {capturedPreviewUrl ? (
          <div className="max-w-md mx-auto space-y-2.5">
            <p className="text-center text-[11px] text-gray-400">
              Photo lives in memory only — discarded automatically after upload.
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                data-testid="receipt-camera-retake-btn"
                onClick={clearCapturedPreview}
                className="flex items-center justify-center gap-1.5 py-3 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className="w-4 h-4" />
                Retake
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                data-testid="receipt-camera-attach-btn"
                onClick={() => void handleConfirmCapture('attach')}
                className="flex items-center justify-center gap-1.5 py-3 px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40"
              >
                <Check className="w-4 h-4" />
                Attach
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                data-testid="receipt-camera-send-btn"
                onClick={() => void handleConfirmCapture('send')}
                className="flex items-center justify-center gap-1.5 py-3 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg transition-colors cursor-pointer disabled:opacity-40"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                Send Now
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-md mx-auto flex items-center justify-between gap-4">
            {/* Gallery fallback button on left */}
            <div className="w-20 flex justify-start">
              {onPickFromGallery && (
                <button
                  type="button"
                  onClick={handleSwitchToGallery}
                  title="Choose existing photo from gallery"
                  className="inline-flex flex-col items-center gap-1 text-[11px] text-gray-300 hover:text-white transition-colors cursor-pointer"
                >
                  <span className="p-2.5 rounded-full bg-white/10 hover:bg-white/20">
                    <ImageIcon className="w-4 h-4" />
                  </span>
                  <span>Gallery</span>
                </button>
              )}
            </div>

            {/* Center Shutter Button */}
            <button
              type="button"
              disabled={!cameraReady || isStarting || Boolean(cameraError)}
              data-testid="receipt-camera-shutter-btn"
              onClick={() => void handleSnap()}
              aria-label="Take receipt photo"
              className="relative w-[72px] h-[72px] rounded-full border-4 border-white flex items-center justify-center transition-transform active:scale-95 disabled:opacity-40 cursor-pointer"
            >
              <span className="w-[56px] h-[56px] rounded-full bg-white hover:bg-gray-100 transition-colors" />
            </button>

            {/* Right helper hint */}
            <div className="w-20 flex justify-end">
              <span className="text-[10px] text-right text-gray-400 leading-tight">
                Align bill inside frame
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
