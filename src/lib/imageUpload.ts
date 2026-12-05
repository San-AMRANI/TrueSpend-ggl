export interface PreparedAiImage {
  data: string;
  mimeType: string;
  previewUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

const DEFAULT_MAX_DIMENSION = 1440;
// Keep serialized data URL well below Vercel's 4.5 MB serverless request limit even alongside 220 KB context telemetry
const DEFAULT_MAX_DATA_URL_BYTES = 850_000;

const SUPPORTED_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;

export function formatImageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function estimateBase64DecodedBytes(dataUrlOrBase64: string): number {
  const b64 = dataUrlOrBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!b64) return 0;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function isSupportedImageFile(file: { type?: string; name?: string }): boolean {
  const type = String(file?.type || '').toLowerCase();
  if (type.startsWith('image/')) return true;
  const name = String(file?.name || '').trim();
  return SUPPORTED_IMAGE_EXT_RE.test(name);
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image data from your device.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image format could not be decoded by your browser. Please upload a PNG, JPG, or WebP screenshot/photo.'));
    img.src = src;
  });
}

/**
 * Compresses, downscales, and normalizes uploaded receipt/financial images into a
 * universally compatible JPEG/PNG data URL safe for mobile, Vercel 4.5MB body limits,
 * NVIDIA NIM VLMs, and Gemini Vision.
 */
export async function prepareImageForAiUpload(
  file: Blob & { name?: string },
  options: { maxDimension?: number; maxDataUrlBytes?: number } = {},
): Promise<PreparedAiImage> {
  if (!isSupportedImageFile(file)) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, or receipt photo).');
  }
  if (file.size <= 0) {
    throw new Error('The selected image file is empty.');
  }

  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const maxDataUrlBytes = options.maxDataUrlBytes ?? DEFAULT_MAX_DATA_URL_BYTES;

  // In non-DOM test environments fall back cleanly to raw Data URL
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    const rawUrl = await readBlobAsDataUrl(file);
    const mimeMatch = rawUrl.match(/^data:([^;]+);base64,/i);
    const mimeType = mimeMatch?.[1] || file.type || 'image/jpeg';
    return {
      data: rawUrl,
      mimeType,
      previewUrl: rawUrl,
      originalBytes: file.size,
      compressedBytes: estimateBase64DecodedBytes(rawUrl),
      width: 0,
      height: 0,
    };
  }

  let objectUrl: string | null = null;
  let img: HTMLImageElement;
  try {
    if (typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(file);
      img = await loadImageElement(objectUrl);
    } else {
      const dataUrl = await readBlobAsDataUrl(file);
      img = await loadImageElement(dataUrl);
    }
  } catch (err) {
    // Fallback attempt via FileReader in case blob URL decoding failed in WebView
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    const fallbackDataUrl = await readBlobAsDataUrl(file).catch(() => null);
    if (!fallbackDataUrl) throw err;
    img = await loadImageElement(fallbackDataUrl);
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const naturalWidth = img.naturalWidth || img.width || 1;
  const naturalHeight = img.naturalHeight || img.height || 1;

  // Fast path: already small JPEG or PNG within safe bounds
  const normalizedInputMime = String(file.type || '').toLowerCase();
  if (
    (normalizedInputMime === 'image/jpeg' || normalizedInputMime === 'image/png') &&
    Math.max(naturalWidth, naturalHeight) <= maxDimension &&
    file.size <= 420_000
  ) {
    const directUrl = await readBlobAsDataUrl(file);
    if (directUrl.length <= maxDataUrlBytes) {
      return {
        data: directUrl,
        mimeType: normalizedInputMime,
        previewUrl: directUrl,
        originalBytes: file.size,
        compressedBytes: estimateBase64DecodedBytes(directUrl),
        width: naturalWidth,
        height: naturalHeight,
      };
    }
  }

  const attempts: Array<{ maxEdge: number; quality: number }> = [
    { maxEdge: maxDimension, quality: 0.86 },
    { maxEdge: maxDimension, quality: 0.74 },
    { maxEdge: 1120, quality: 0.68 },
    { maxEdge: 880, quality: 0.6 },
  ];

  let bestUrl = '';
  let bestWidth = naturalWidth;
  let bestHeight = naturalHeight;

  for (const attempt of attempts) {
    const scale = Math.min(1, attempt.maxEdge / Math.max(naturalWidth, naturalHeight));
    const targetW = Math.max(1, Math.round(naturalWidth * scale));
    const targetH = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize image processor canvas.');
    }

    // Fill white background so transparent PNG receipts never turn black when encoded as JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const encoded = canvas.toDataURL('image/jpeg', attempt.quality);
    bestUrl = encoded;
    bestWidth = targetW;
    bestHeight = targetH;

    if (encoded.length <= maxDataUrlBytes) {
      break;
    }
  }

  if (!bestUrl || bestUrl.length > 2_500_000) {
    throw new Error('This image is too large to process cleanly. Please crop or pick a smaller photo.');
  }

  return {
    data: bestUrl,
    mimeType: 'image/jpeg',
    previewUrl: bestUrl,
    originalBytes: file.size,
    compressedBytes: estimateBase64DecodedBytes(bestUrl),
    width: bestWidth,
    height: bestHeight,
  };
}
