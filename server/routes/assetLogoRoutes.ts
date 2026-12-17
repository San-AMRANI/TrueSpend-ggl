import { Router, type Request, type Response } from 'express';
import {
  CRYPTO_LOGO_SYMBOLS,
  getTickerLogoMeta,
  isValidLogoSymbol,
  normalizeLogoSymbol,
} from '../../src/lib/stockLogos.js';

const router = Router();

const ALLOWED_UPSTREAM_HOSTS = new Set<string>([
  'images.financialmodelingprep.com',
  'raw.githubusercontent.com',
  'www.google.com',
  't0.gstatic.com',
  't1.gstatic.com',
  't2.gstatic.com',
  't3.gstatic.com',
  's2.googleusercontent.com',
  'encrypted-tbn0.gstatic.com',
]);

const MAX_LOGO_BYTES = 256 * 1024; // 256 KB hard cap
const MIN_LOGO_BYTES = 120; // reject empty/tiny 1x1 placeholders
const FETCH_TIMEOUT_MS = 3500;
const MAX_REDIRECTS = 2;
const CACHE_HIT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CACHE_MISS_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 600;

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 300;
const MAX_RATE_KEYS = 2000;

interface CachedLogoEntry {
  buffer: Buffer | null;
  contentType: string | null;
  expiresAt: number;
}

const logoCache = new Map<string, CachedLogoEntry>();
const inFlight = new Map<string, Promise<{ buffer: Buffer; contentType: string } | null>>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(req: Request): boolean {
  const now = Date.now();
  const forwarded = typeof req.headers['x-forwarded-for'] === 'string'
    ? req.headers['x-forwarded-for'].split(',')[0].trim()
    : '';
  const ip = forwarded || req.ip || 'unknown';
  const existing = rateBuckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    if (rateBuckets.size >= MAX_RATE_KEYS) {
      rateBuckets.clear();
    }
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= RATE_MAX_REQUESTS) {
    return false;
  }
  existing.count += 1;
  return true;
}

function detectSafeRasterContentType(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  // ICO / CUR: 00 00 01 00 or 00 00 02 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && (buf[2] === 0x01 || buf[2] === 0x02) && buf[3] === 0x00) {
    return 'image/x-icon';
  }
  // Explicitly reject SVG, HTML, XML, GIF, and arbitrary binary payloads.
  return null;
}

function isAllowedUpstreamUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_UPSTREAM_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchAllowlistedImage(startUrl: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  let currentUrl = isAllowedUpstreamUrl(startUrl);
  if (!currentUrl) return null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response: globalThis.Response;
    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          Accept: 'image/png,image/webp,image/jpeg,image/x-icon;q=0.8,*/*;q=0.1',
          'User-Agent': 'TrueSpendAssetIconFetcher/1.0',
        },
      });
    } catch {
      return null;
    }

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc || hop === MAX_REDIRECTS) return null;
      let resolved: URL;
      try {
        resolved = new URL(loc, currentUrl);
      } catch {
        return null;
      }
      const allowedNext = isAllowedUpstreamUrl(resolved.toString());
      if (!allowedNext) return null;
      currentUrl = allowedNext;
      continue;
    }

    if (!response.ok) return null;

    const declaredLen = Number(response.headers.get('content-length') || '0');
    if (Number.isFinite(declaredLen) && declaredLen > MAX_LOGO_BYTES) {
      return null;
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    const reader = response.body?.getReader();
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          totalBytes += value.byteLength;
          if (totalBytes > MAX_LOGO_BYTES) {
            await reader.cancel().catch(() => undefined);
            return null;
          }
          chunks.push(value);
        }
      } catch {
        return null;
      }
    } else {
      const ab = await response.arrayBuffer().catch(() => null);
      if (!ab || ab.byteLength > MAX_LOGO_BYTES) return null;
      chunks.push(new Uint8Array(ab));
      totalBytes = ab.byteLength;
    }

    if (totalBytes < MIN_LOGO_BYTES) return null;
    const buffer = Buffer.concat(chunks, totalBytes);
    const contentType = detectSafeRasterContentType(buffer);
    if (!contentType) return null;

    return { buffer, contentType };
  }

  return null;
}

function buildCandidateUrls(symbol: string): string[] {
  const meta = getTickerLogoMeta(symbol);
  const urls: string[] = [];

  if (CRYPTO_LOGO_SYMBOLS.has(symbol) && (!meta || meta.isCrypto)) {
    urls.push(
      `https://raw.githubusercontent.com/spothq/cryptocurrency-icons/master/128/color/${encodeURIComponent(
        symbol.toLowerCase()
      )}.png`
    );
  }

  // Official stock/ETF symbol logo PNGs (skip Moroccan BVC .CS symbols which 404 on FMP)
  const fmpSym = meta?.fmpSymbol || symbol;
  if (!meta?.isCrypto && !fmpSym.endsWith('.CS')) {
    urls.push(`https://images.financialmodelingprep.com/symbol/${encodeURIComponent(fmpSym)}.png`);
  }

  // Only query Google favicon service for domains explicitly listed in our curated allowlist
  if (meta?.domain) {
    urls.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(meta.domain)}&sz=128`);
  }

  return urls;
}

function setCache(symbol: string, entry: CachedLogoEntry) {
  if (logoCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = logoCache.keys().next().value;
    if (oldestKey) logoCache.delete(oldestKey);
  }
  logoCache.set(symbol, entry);
}

/**
 * Public read-only asset logo endpoint (no user or financial data).
 * Returns verified raster logos strictly from allowlisted hosts for normalized ticker symbols.
 */
router.get('/assets/logo/:symbol', async (req: Request, res: Response) => {
  if (!checkRateLimit(req)) {
    res.status(429).json({ error: 'Too many icon requests. Please wait a moment.' });
    return;
  }

  const raw = String(req.params.symbol || '');
  const symbol = normalizeLogoSymbol(raw);
  if (!isValidLogoSymbol(symbol)) {
    res.status(400).end();
    return;
  }

  const now = Date.now();
  const cached = logoCache.get(symbol);
  if (cached && cached.expiresAt > now) {
    if (!cached.buffer || !cached.contentType) {
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Content-Length', String(cached.buffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.send(cached.buffer);
    return;
  }

  let promise = inFlight.get(symbol);
  if (!promise) {
    promise = (async () => {
      const candidates = buildCandidateUrls(symbol);
      for (const url of candidates) {
        const result = await fetchAllowlistedImage(url);
        if (result) {
          setCache(symbol, {
            buffer: result.buffer,
            contentType: result.contentType,
            expiresAt: Date.now() + CACHE_HIT_TTL_MS,
          });
          return result;
        }
      }
      setCache(symbol, {
        buffer: null,
        contentType: null,
        expiresAt: Date.now() + CACHE_MISS_TTL_MS,
      });
      return null;
    })().finally(() => {
      inFlight.delete(symbol);
    });
    inFlight.set(symbol, promise);
  }

  const resolved = await promise;
  if (!resolved) {
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.status(404).end();
    return;
  }

  res.setHeader('Content-Type', resolved.contentType);
  res.setHeader('Content-Length', String(resolved.buffer.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  res.send(resolved.buffer);
});

export default router;
