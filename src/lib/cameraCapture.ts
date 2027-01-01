export type CameraFacingMode = 'environment' | 'user';

export type CameraErrorKind =
  | 'permission_denied'
  | 'no_camera'
  | 'camera_busy'
  | 'insecure_context'
  | 'unsupported'
  | 'unknown';

export interface ClassifiedCameraError {
  kind: CameraErrorKind;
  title: string;
  message: string;
  canOpenAppSettings: boolean;
}

/**
 * Progressive getUserMedia constraints ordered from crisp receipt-OCR quality
 * down to universal fallback so Android WebView, iOS Safari, and desktop webcams
 * all open cleanly without overconstraint failures.
 */
export function buildCameraConstraintFallbacks(
  facing: CameraFacingMode = 'environment',
): MediaStreamConstraints[] {
  return [
    {
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1920 },
        height: { ideal: 1440 },
      },
      audio: false,
    },
    {
      video: {
        facingMode: facing,
      },
      audio: false,
    },
    {
      video: true,
      audio: false,
    },
  ];
}

export function classifyCameraError(
  err: unknown,
  isNativeAndroid = false,
): ClassifiedCameraError {
  const rawName = String((err as any)?.name || '').trim();
  const rawMessage = String((err as any)?.message || '').trim();
  const lower = `${rawName} ${rawMessage}`.toLowerCase();

  if (
    rawName === 'InsecureContextError' ||
    lower.includes('secure context') ||
    lower.includes('https')
  ) {
    return {
      kind: 'insecure_context',
      title: 'Secure Connection Required',
      message:
        'Live camera access requires HTTPS (or the TrueSpend Android app). You can still upload a photo from your device.',
      canOpenAppSettings: false,
    };
  }

  if (
    rawName === 'CameraUnsupportedError' ||
    lower.includes('mediadevices') ||
    lower.includes('not supported')
  ) {
    return {
      kind: 'unsupported',
      title: 'Camera Unavailable in This Browser',
      message:
        'Your browser does not expose live in-app camera capture here. Use Gallery / Files below to attach a bill.',
      canOpenAppSettings: false,
    };
  }

  if (
    rawName === 'NotAllowedError' ||
    rawName === 'PermissionDeniedError' ||
    rawName === 'SecurityError' ||
    lower.includes('permission denied') ||
    lower.includes('not allowed')
  ) {
    return {
      kind: 'permission_denied',
      title: 'Camera Access Needed',
      message: isNativeAndroid
        ? 'Allow Camera permission for TrueSpend so you can snap bills directly in chat without saving photos to your gallery.'
        : 'Allow camera access in your browser site settings so you can snap bills directly in chat without saving them to your device.',
      canOpenAppSettings: isNativeAndroid,
    };
  }

  if (
    rawName === 'NotFoundError' ||
    rawName === 'DevicesNotFoundError' ||
    lower.includes('no camera') ||
    lower.includes('requested device not found')
  ) {
    return {
      kind: 'no_camera',
      title: 'No Camera Detected',
      message:
        'No camera was found on this device. You can still attach a bill or receipt image from your files.',
      canOpenAppSettings: false,
    };
  }

  if (
    rawName === 'NotReadableError' ||
    rawName === 'TrackStartError' ||
    lower.includes('in use') ||
    lower.includes('could not start video source')
  ) {
    return {
      kind: 'camera_busy',
      title: 'Camera Is Busy',
      message:
        'Another app or tab is currently using the camera. Close it and tap Try Again.',
      canOpenAppSettings: false,
    };
  }

  return {
    kind: 'unknown',
    title: 'Could Not Start Camera',
    message:
      rawMessage ||
      'Unable to open the camera right now. Try again or pick an image from your device.',
    canOpenAppSettings: isNativeAndroid,
  };
}

/**
 * Opens a live camera MediaStream purely in memory with graceful constraint fallback.
 * Never writes anything to device storage or gallery.
 */
export async function openCameraStreamWithFallback(
  facing: CameraFacingMode = 'environment',
): Promise<MediaStream> {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    const err = new Error('Camera access requires a secure HTTPS context.');
    err.name = 'InsecureContextError';
    throw err;
  }

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    const err = new Error('MediaDevices getUserMedia is not supported in this browser.');
    err.name = 'CameraUnsupportedError';
    throw err;
  }

  const attempts = buildCameraConstraintFallbacks(facing);
  let lastError: unknown = null;

  for (let i = 0; i < attempts.length; i++) {
    try {
      return await navigator.mediaDevices.getUserMedia(attempts[i]);
    } catch (err: any) {
      lastError = err;
      const name = String(err?.name || '');
      // Do not re-prompt if user explicitly denied permission or camera is locked
      if (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'SecurityError' ||
        name === 'NotReadableError'
      ) {
        throw err;
      }
    }
  }

  throw lastError || new Error('Could not access camera.');
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header?.match(/^data:([^;]+);base64$/i);
  const mime = mimeMatch?.[1] || 'image/jpeg';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) {
            resolve(blob);
          } else {
            try {
              resolve(dataUrlToBlob(canvas.toDataURL('image/jpeg', quality)));
            } catch (err) {
              reject(err);
            }
          }
        },
        'image/jpeg',
        quality,
      );
    } else {
      try {
        resolve(dataUrlToBlob(canvas.toDataURL('image/jpeg', quality)));
      } catch (err) {
        reject(err);
      }
    }
  });
}

/**
 * Captures the current live video frame onto an offscreen canvas and encodes an
 * ephemeral in-memory JPEG Blob (never saved to the phone gallery or filesystem).
 */
export async function captureVideoFrameToBlob(
  video: HTMLVideoElement,
  options: { maxDimension?: number; quality?: number } = {},
): Promise<Blob> {
  const maxDimension = options.maxDimension ?? 1600;
  const quality = options.quality ?? 0.92;

  const vw = video.videoWidth || 0;
  const vh = video.videoHeight || 0;
  if (vw <= 0 || vh <= 0) {
    throw new Error('Camera feed is still warming up. Please wait a moment and tap capture again.');
  }

  const scale = Math.min(1, maxDimension / Math.max(vw, vh));
  const targetW = Math.max(1, Math.round(vw * scale));
  const targetH = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize capture canvas.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(video, 0, 0, targetW, targetH);

  return canvasToJpegBlob(canvas, quality);
}

/**
 * Rotates an in-memory image Blob 90 degrees clockwise so sideways bills/receipts
 * can be straightened before sending to Vision OCR.
 */
export async function rotateImageBlob90(blob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode captured photo for rotation.'));
      el.src = url;
    });

    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    const canvas = document.createElement('canvas');
    canvas.width = h;
    canvas.height = w;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize rotation canvas.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);

    return await canvasToJpegBlob(canvas, 0.92);
  } finally {
    URL.revokeObjectURL(url);
  }
}
