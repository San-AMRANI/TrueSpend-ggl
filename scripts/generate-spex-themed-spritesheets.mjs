#!/usr/bin/env node
/**
 * High-Definition Lossless ARGB Spex Multi-Theme Spritesheet Generator
 *
 * Generates crystal-clear, full 4:4:4 ARGB lossless WebP 8x11 (1536x2288) animated
 * spritesheets for all 5 non-vintage Spex theme editions (`light`, `kyoto`, `dark`,
 * `terminal`, `tokyo`) from the lossless master Vintage PNG.
 *
 * Quality pipeline:
 *  1. Per-cell bounding-box analysis (all 76 frames) to locate the forehead "SPEX" lettering
 *     even during jumps, flights, and 16-angle head rotations.
 *  2. Edge-preserving bilateral denoising on shell pixels to strip vintage parchment speckles
 *     so sleek ceramic/carbon/obsidian/cyber editions have studio-smooth 3D gradients.
 *  3. Full-dynamic-range glossy 3D specular S-curves calibrated directly against each
 *     edition's 1024x1024 studio reference artwork (`src/assets/spex-*.png`).
 *  4. Luminous emissive "SPEX" forehead lettering on dark/cyber editions.
 *  5. Subtle alpha-safe unsharp detail pass + TRUE LOSSLESS 4:4:4 ARGB WebP (`-lossless 1`)
 *     — zero YUV 4:2:0 chroma subsampling, zero TV-range crush, zero block artifacts.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const COLS = 8;
const ROWS = 11;
const CELL_W = 192;
const CELL_H = 208;
const WIDTH = COLS * CELL_W;   // 1536
const HEIGHT = ROWS * CELL_H;  // 2288

const MASTER_PNG = path.resolve('public/assets/aistudio/SPEX-spritesheet-v2_cbf6b027.png');
const OUT_DIR = path.resolve('public/assets/spex');

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  const s = max > 1e-6 ? d / max : 0;
  return [h, s, max];
}

function hsvToRgb(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [clamp01(r + m), clamp01(g + m), clamp01(b + m)];
}

/**
 * Continuous material classification for the Vintage master spritesheet.
 */
function classifyVintagePixel(h, s, v) {
  // 1. Forest-green wings, wrist cuffs, inner clockwork dial
  const wGreenHue = smoothstep(56, 76, h) * (1 - smoothstep(168, 195, h));
  const wGreen = wGreenHue * smoothstep(0.11, 0.24, s) * smoothstep(0.08, 0.18, v);

  // 2. Glowing warm amber-yellow chevron eyes, cheek dots, wing glow lines
  const wGlowHue = smoothstep(24, 34, h) * (1 - smoothstep(56, 68, h));
  const wGlow =
    wGlowHue *
    smoothstep(0.44, 0.68, s) *
    smoothstep(0.68, 0.86, v) *
    (1 - wGreen);

  // 3. Ivory / parchment ceramic shell
  // Wider saturation window keeps warm-shaded porcelain cheeks/belly inside the shell material
  const wShellSat = 1 - smoothstep(0.32, 0.56, s);
  const wShellVal = smoothstep(0.28, 0.50, v);
  const wShell = wShellSat * wShellVal * (1 - wGreen) * (1 - wGlow);

  // 4. Dark seams, outlines, earcups, feet, forehead text
  const wDark = (1 - smoothstep(0.14, 0.32, v)) * (1 - wGreen * 0.7) * (1 - wGlow);

  // 5. Burnt-orange / terracotta inner visor face, shoulders, hands, warm brass
  const wOrangeRaw = Math.max(0, 1 - wGreen - wGlow - wShell - wDark);

  const sum = wGreen + wGlow + wShell + wDark + wOrangeRaw || 1;
  return {
    shell: wShell / sum,
    glow: wGlow / sum,
    orange: wOrangeRaw / sum,
    green: wGreen / sum,
    dark: wDark / sum,
  };
}

/**
 * Precompute per-pixel HSV, material weights, denoised shell luminance,
 * and forehead "SPEX" lettering mask across all 76 cells.
 */
function analyzeMasterSheet(srcRaw) {
  const numPixels = WIDTH * HEIGHT;
  const hArr = new Float32Array(numPixels);
  const sArr = new Float32Array(numPixels);
  const vArr = new Float32Array(numPixels);
  const wShellArr = new Float32Array(numPixels);
  const wGlowArr = new Float32Array(numPixels);
  const wOrangeArr = new Float32Array(numPixels);
  const wGreenArr = new Float32Array(numPixels);
  const wDarkArr = new Float32Array(numPixels);

  for (let p = 0; p < numPixels; p++) {
    const i = p * 4;
    if (srcRaw[i + 3] === 0) continue;
    const [h, s, v] = rgbToHsv(srcRaw[i] / 255, srcRaw[i + 1] / 255, srcRaw[i + 2] / 255);
    hArr[p] = h;
    sArr[p] = s;
    vArr[p] = v;
    const w = classifyVintagePixel(h, s, v);
    wShellArr[p] = w.shell;
    wGlowArr[p] = w.glow;
    wOrangeArr[p] = w.orange;
    wGreenArr[p] = w.green;
    wDarkArr[p] = w.dark;
  }

  // Pass 1: Edge-preserving 3x3 bilateral luminance smoothing for shell pixels
  // Strips vintage parchment speckles while preserving crisp seam edges & glossy gradients
  const smoothVArr = new Float32Array(vArr);
  for (let y = 1; y < HEIGHT - 1; y++) {
    const rowOff = y * WIDTH;
    for (let x = 1; x < WIDTH - 1; x++) {
      const p = rowOff + x;
      const ws = wShellArr[p];
      if (ws < 0.35 || srcRaw[p * 4 + 3] < 200) continue;

      const centerV = vArr[p];
      let acc = 0;
      let wSum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const nRow = (y + dy) * WIDTH;
        for (let dx = -1; dx <= 1; dx++) {
          const np = nRow + (x + dx);
          if (srcRaw[np * 4 + 3] < 200 || wShellArr[np] < 0.35) continue;
          const nv = vArr[np];
          const dv = nv - centerV;
          // Range sigma ~ 0.085 removes paper speckles without blurring real seams/highlights
          const rangeW = Math.exp(-(dv * dv) / (2 * 0.085 * 0.085));
          const spatialW = dx === 0 && dy === 0 ? 1.5 : (dx === 0 || dy === 0 ? 1.0 : 0.7);
          const weight = rangeW * spatialW * wShellArr[np];
          acc += nv * weight;
          wSum += weight;
        }
      }
      if (wSum > 0) {
        const smoothed = acc / wSum;
        smoothVArr[p] = centerV * (1 - ws * 0.85) + smoothed * (ws * 0.85);
      }
    }
  }

  // Pass 2: Per-cell forehead "SPEX" lettering mask
  // Detects dark ink pixels in the upper forehead dome surrounded by bright shell pixels
  const foreheadTextArr = new Float32Array(numPixels);
  for (let cellRow = 0; cellRow < ROWS; cellRow++) {
    for (let cellCol = 0; cellCol < COLS; cellCol++) {
      const x0 = cellCol * CELL_W;
      const y0 = cellRow * CELL_H;
      let minX = CELL_W, maxX = -1, minY = CELL_H, maxY = -1;

      for (let ly = 0; ly < CELL_H; ly++) {
        const rowOff = (y0 + ly) * WIDTH + x0;
        for (let lx = 0; lx < CELL_W; lx++) {
          if (srcRaw[(rowOff + lx) * 4 + 3] > 60) {
            if (lx < minX) minX = lx;
            if (lx > maxX) maxX = lx;
            if (ly < minY) minY = ly;
            if (ly > maxY) maxY = ly;
          }
        }
      }
      if (maxX <= minX || maxY <= minY) continue;

      const bodyW = maxX - minX;
      const bodyH = maxY - minY;
      // Forehead text band sits strictly in upper dome above the visor (6%..21% of robot height)
      const bandY0 = Math.max(2, Math.floor(minY + bodyH * 0.06));
      const bandY1 = Math.min(CELL_H - 3, Math.ceil(minY + bodyH * 0.21));
      const bandX0 = Math.max(2, Math.floor(minX + bodyW * 0.35));
      const bandX1 = Math.min(CELL_W - 3, Math.ceil(minX + bodyW * 0.65));

      for (let ly = bandY0; ly <= bandY1; ly++) {
        const y = y0 + ly;
        for (let lx = bandX0; lx <= bandX1; lx++) {
          const x = x0 + lx;
          const p = y * WIDTH + x;
          if (srcRaw[p * 4 + 3] < 160) continue;
          const v = vArr[p];
          if (v > 0.76) continue;

          // 11x11 neighborhood reliably surrounds the interior of solid letter strokes
          let brightShellCount = 0;
          let totalCount = 0;
          for (let dy = -5; dy <= 5; dy++) {
            const ny = y + dy;
            if (ny < y0 || ny >= y0 + CELL_H) continue;
            for (let dx = -5; dx <= 5; dx++) {
              const nx = x + dx;
              if (nx < x0 || nx >= x0 + CELL_W) continue;
              const np = ny * WIDTH + nx;
              if (srcRaw[np * 4 + 3] > 160) {
                totalCount++;
                if (wShellArr[np] > 0.50 && vArr[np] > 0.72) {
                  brightShellCount++;
                }
              }
            }
          }
          const shellRatio = totalCount > 0 ? brightShellCount / totalCount : 0;
          if (shellRatio > 0.28) {
            // Strong solid fill across stroke centers + crisp anti-aliased edges
            const inkStrength = clamp01((0.78 - v) / 0.26) * smoothstep(0.28, 0.48, shellRatio);
            foreheadTextArr[p] = inkStrength;
          }
        }
      }
    }
  }

  return {
    hArr,
    sArr,
    vArr,
    smoothVArr,
    wShellArr,
    wGlowArr,
    wOrangeArr,
    wGreenArr,
    wDarkArr,
    foreheadTextArr,
  };
}

/**
 * Glossy dark-armor studio reflectance curve:
 * Preserves deep obsidian shadows (0.05..0.12), rich satin midtones (0.14..0.28),
 * and bright glossy studio specular highlights (0.35..0.58) so 3D form pops!
 */
function glossyDarkArmorValue(v, minV, midV, maxV) {
  const t = clamp01((v - 0.24) / 0.76);
  // Dual-exponent specular curve: rich deep body + crisp studio specular roll-off at top
  const body = minV + Math.pow(t, 1.35) * (midV - minV);
  const spec = Math.pow(smoothstep(0.68, 1.0, t), 1.8) * (maxV - midV);
  return clamp01(body + spec);
}

/**
 * Edition material transformers calibrated directly to the 1024x1024 studio artworks.
 */
const EDITIONS = {
  light: {
    denoiseShell: true,
    sharpenAmount: 0.22,
    foreheadRgb: [0.31, 0.29, 0.76], // Crisp royal indigo "SPEX"
    shade(h, s, v, sv, w) {
      // Silky-smooth Swiss Alabaster ceramic preserving soft 3D silver-cool shading (no harsh blowouts)
      const t = clamp01((sv - 0.24) / 0.76);
      const ceramicV = clamp01(0.42 + Math.pow(t, 0.86) * 0.56);
      const shell = hsvToRgb(224, clamp01(0.015 + (1 - t) * 0.10), ceramicV);

      // Luminous mint-cyan chevron eyes & chest core
      const glow = hsvToRgb(
        164,
        clamp01(0.48 + s * 0.24),
        clamp01(Math.min(1, v * 1.07 + 0.06))
      );

      // Deep midnight-navy visor interior & smooth royal indigo-violet shoulders/hands
      const isBrightAccent = smoothstep(0.48, 0.74, v);
      const orange = hsvToRgb(
        236 + isBrightAccent * 6,
        clamp01(0.62 + isBrightAccent * 0.16),
        clamp01(v < 0.48 ? v * 0.58 : 0.28 + (v - 0.48) * 1.18)
      );

      // Vivid sapphire-indigo wings & teal-cyan wrist cuffs
      const green = hsvToRgb(
        196,
        clamp01(Math.max(0.62, s * 0.92)),
        clamp01(v * 1.42 + 0.10)
      );

      const dark = hsvToRgb(230, clamp01(0.28 + s * 0.12), clamp01(v * 0.84));

      return [
        shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
        shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
        shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
      ];
    },
  },

  kyoto: {
    denoiseShell: true,
    sharpenAmount: 0.22,
    foreheadRgb: [0.30, 0.36, 0.31], // Crisp matte slate-sage "SPEX"
    shade(h, s, v, sv, w) {
      // Smooth warm washi-stone off-white ceramic
      const t = clamp01((sv - 0.25) / 0.75);
      const washiV = clamp01(0.44 + Math.pow(t, 0.78) * 0.52);
      const shell = hsvToRgb(52, clamp01(0.04 + (1 - t) * 0.11), washiV);

      // Luminous pastel jade-mint visor eyes & chest rings
      const glow = hsvToRgb(
        142,
        clamp01(0.42 + s * 0.22),
        clamp01(Math.min(1, v * 1.07 + 0.05))
      );

      // Warm hinoki wood on bright terracotta shoulders/hands; deep botanical sage on visor interior
      const isVisorShadow = 1 - smoothstep(0.42, 0.62, v);
      const orangeHue = 29 * (1 - isVisorShadow) + 144 * isVisorShadow;
      const orangeSat = clamp01(s * (0.64 * (1 - isVisorShadow) + 0.34 * isVisorShadow));
      const orangeVal = clamp01(v * (0.90 * (1 - isVisorShadow) + 0.66 * isVisorShadow));
      const orange = hsvToRgb(orangeHue, orangeSat, orangeVal);

      // Rich matte matcha-sage wings & cuffs
      const green = hsvToRgb(
        136,
        clamp01(Math.max(0.36, s * 0.66)),
        clamp01(v * 1.32 + 0.08)
      );

      const dark = hsvToRgb(138, clamp01(0.24 + s * 0.10), clamp01(v * 0.86));

      return [
        shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
        shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
        shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
      ];
    },
  },

  dark: {
    denoiseShell: true,
    sharpenAmount: 0.28,
    foreheadRgb: [0.46, 0.50, 0.98], // Luminous electric indigo-violet "SPEX"
    shade(h, s, v, sv, w) {
      // Glossy Midnight Carbon Obsidian: rich dark shadow -> satin slate -> bright studio specular!
      const armorV = glossyDarkArmorValue(sv, 0.07, 0.29, 0.54);
      const shell = hsvToRgb(228, clamp01(0.18 + (1 - armorV) * 0.12), armorV);

      // Blazing mint-cyan chevron eyes & chest core
      const glow = hsvToRgb(
        164,
        clamp01(0.58 + s * 0.24),
        clamp01(Math.min(1, v * 1.09 + 0.08))
      );

      // Pitch midnight-obsidian visor & glossy electric indigo-violet shoulders/hands
      const isShoulderBright = smoothstep(0.50, 0.75, v);
      const orange = hsvToRgb(
        244,
        clamp01(0.38 + isShoulderBright * 0.42),
        clamp01(0.06 + v * (0.20 + isShoulderBright * 0.48))
      );

      // Electric indigo-violet wings & teal-indigo accents
      const green = hsvToRgb(
        242,
        clamp01(Math.max(0.66, s * 0.96)),
        clamp01(v * 1.62 + 0.14)
      );

      const dark = hsvToRgb(230, 0.24, clamp01(v * 0.36 + 0.02));

      return [
        shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
        shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
        shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
      ];
    },
  },

  terminal: {
    denoiseShell: true,
    sharpenAmount: 0.28,
    foreheadRgb: [1.0, 0.72, 0.16], // Luminous phosphor amber-gold "SPEX"
    shade(h, s, v, sv, w) {
      // Glossy Stealth Gunmetal Chassis with crisp metallic studio crown highlights
      const armorV = glossyDarkArmorValue(sv, 0.06, 0.25, 0.50);
      const shell = hsvToRgb(215, clamp01(0.11 + (1 - armorV) * 0.08), armorV);

      // Blazing phosphor amber-gold chevron eyes, radar chest & wing lines
      const glow = hsvToRgb(
        38,
        clamp01(Math.max(0.86, s * 1.10)),
        clamp01(Math.min(1, v * 1.10 + 0.08))
      );

      // Pitch-black stealth visor interior & brushed bullion-gold accents on bright joints
      const isTrimBright = smoothstep(0.52, 0.78, v);
      const orange = hsvToRgb(
        35,
        clamp01(0.14 + isTrimBright * 0.68),
        clamp01(0.03 + v * (0.14 + isTrimBright * 0.54))
      );

      // Tactical radar-emerald / cyber-teal cuffs & inner dial accents
      const green = hsvToRgb(
        176,
        clamp01(Math.max(0.58, s * 0.90)),
        clamp01(v * 1.38 + 0.10)
      );

      const dark = hsvToRgb(215, 0.14, clamp01(v * 0.30 + 0.02));

      return [
        shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
        shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
        shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
      ];
    },
  },

  tokyo: {
    denoiseShell: true,
    sharpenAmount: 0.28,
    foreheadRgb: [0.30, 0.95, 1.0], // Blazing electric cyan neon "SPEX"
    shade(h, s, v, sv, w) {
      // Glossy Midnight Cyber-Obsidian armor with cool violet-blue specular reflections
      const armorV = glossyDarkArmorValue(sv, 0.06, 0.26, 0.52);
      const shell = hsvToRgb(236, clamp01(0.28 + (1 - armorV) * 0.14), armorV);

      // Blazing hot neon-magenta chevron eyes, cheek dots & cyber wing-glow
      const glow = hsvToRgb(
        322,
        clamp01(Math.max(0.76, s * 1.02)),
        clamp01(Math.min(1, v * 1.10 + 0.08))
      );

      // Translucent hot-magenta cyber visor & deep violet-magenta metallic joints
      const orange = hsvToRgb(
        314,
        clamp01(0.54 + s * 0.34),
        clamp01(0.06 + v * 0.60)
      );

      // Blazing electric cyan neon wings, cuffs, and inner cyber core!
      const green = hsvToRgb(
        186,
        clamp01(Math.max(0.86, s * 1.08)),
        clamp01(v * 1.78 + 0.24)
      );

      const dark = hsvToRgb(246, 0.34, clamp01(v * 0.34 + 0.02));

      return [
        shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
        shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
        shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
      ];
    },
  },
};

/**
 * Alpha-safe subtle unsharp mask (3x3 Laplacian) to make eyes, lettering,
 * wing lines, and chest dial razor-sharp without ringing transparent edges.
 */
function applyAlphaSafeSharpen(buf, amount) {
  if (amount <= 0) return buf;
  const out = Buffer.from(buf);
  for (let y = 1; y < HEIGHT - 1; y++) {
    const rowOff = y * WIDTH;
    for (let x = 1; x < WIDTH - 1; x++) {
      const p = rowOff + x;
      const idx = p * 4;
      const a = buf[idx + 3];
      if (a < 235) continue;

      const pL = idx - 4;
      const pR = idx + 4;
      const pU = idx - WIDTH * 4;
      const pD = idx + WIDTH * 4;
      // Skip pixels directly touching semi-transparent boundary to prevent edge halo
      if (buf[pL + 3] < 235 || buf[pR + 3] < 235 || buf[pU + 3] < 235 || buf[pD + 3] < 235) {
        continue;
      }

      for (let c = 0; c < 3; c++) {
        const center = buf[idx + c];
        const avg = (buf[pL + c] + buf[pR + c] + buf[pU + c] + buf[pD + c]) * 0.25;
        const val = center + (center - avg) * amount;
        out[idx + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
    }
  }
  return out;
}

function main() {
  if (!fs.existsSync(MASTER_PNG)) {
    throw new Error(`Master spritesheet not found: ${MASTER_PNG}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('Decoding lossless master spritesheet...');
  const srcRaw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', MASTER_PNG, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  if (srcRaw.length !== WIDTH * HEIGHT * 4) {
    throw new Error(`Unexpected raw size ${srcRaw.length}, expected ${WIDTH * HEIGHT * 4}`);
  }

  console.log('Analyzing 76 frames (bilateral shell denoise + forehead SPEX mask)...');
  const analysis = analyzeMasterSheet(srcRaw);

  const editionKeys = Object.keys(EDITIONS);
  const generatedBuffers = { vintage: srcRaw };

  for (const key of editionKeys) {
    const t0 = Date.now();
    const spec = EDITIONS[key];
    const shaded = Buffer.allocUnsafe(srcRaw.length);

    for (let p = 0; p < WIDTH * HEIGHT; p++) {
      const i = p * 4;
      const a = srcRaw[i + 3];
      if (a === 0) {
        shaded[i] = 0;
        shaded[i + 1] = 0;
        shaded[i + 2] = 0;
        shaded[i + 3] = 0;
        continue;
      }

      const h = analysis.hArr[p];
      const s = analysis.sArr[p];
      const v = analysis.vArr[p];
      const sv = spec.denoiseShell ? analysis.smoothVArr[p] : v;
      const weights = {
        shell: analysis.wShellArr[p],
        glow: analysis.wGlowArr[p],
        orange: analysis.wOrangeArr[p],
        green: analysis.wGreenArr[p],
        dark: analysis.wDarkArr[p],
      };

      let [nr, ng, nb] = spec.shade(h, s, v, sv, weights);

      // Blend luminous/crisp forehead "SPEX" lettering cleanly over the helmet dome
      const textW = analysis.foreheadTextArr[p];
      if (textW > 0.01 && spec.foreheadRgb) {
        nr = nr * (1 - textW) + spec.foreheadRgb[0] * textW;
        ng = ng * (1 - textW) + spec.foreheadRgb[1] * textW;
        nb = nb * (1 - textW) + spec.foreheadRgb[2] * textW;
      }

      shaded[i] = Math.round(clamp01(nr) * 255);
      shaded[i + 1] = Math.round(clamp01(ng) * 255);
      shaded[i + 2] = Math.round(clamp01(nb) * 255);
      shaded[i + 3] = a;
    }

    const finalBuf = applyAlphaSafeSharpen(shaded, spec.sharpenAmount);
    generatedBuffers[key] = finalBuf;

    const webpPath = path.join(OUT_DIR, `spex-spritesheet-${key}.webp`);
    // CRITICAL: -lossless 1 encodes TRUE 4:4:4 ARGB (matching SPEX-spritesheet-v2_e340fd32.webp)
    // Zero YUV 4:2:0 chroma blur, zero TV-range crush, zero JPEG/WebP block artifacts!
    execFileSync(
      'ffmpeg',
      [
        '-v', 'error',
        '-y',
        '-f', 'rawvideo',
        '-pix_fmt', 'rgba',
        '-s', `${WIDTH}x${HEIGHT}`,
        '-i', '-',
        '-c:v', 'libwebp',
        '-lossless', '1',
        '-compression_level', '6',
        '-q:v', '90',
        webpPath,
      ],
      { input: finalBuf, maxBuffer: 64 * 1024 * 1024 }
    );

    const bytes = fs.statSync(webpPath).size;
    console.log(`Generated LOSSLESS ARGB ${webpPath} (${(bytes / 1024).toFixed(0)} KB) in ${Date.now() - t0}ms`);
  }

  if (process.argv.includes('--zoom-preview')) {
    const order = ['vintage', 'light', 'kyoto', 'dark', 'terminal', 'tokyo'];
    const stripW = order.length * CELL_W;
    const stripH = 2 * CELL_H; // Row 0: idle (0,0) on light bg, Row 1: waving (3,2) on dark bg
    const strip = Buffer.alloc(stripW * stripH * 4);

    for (let y = 0; y < stripH; y++) {
      const isDarkRow = y >= CELL_H;
      for (let x = 0; x < stripW; x++) {
        const di = (y * stripW + x) * 4;
        strip[di] = isDarkRow ? 18 : 244;
        strip[di + 1] = isDarkRow ? 22 : 246;
        strip[di + 2] = isDarkRow ? 34 : 250;
        strip[di + 3] = 255;
      }
    }

    const cells = [
      { row: 0, col: 0 },
      { row: 3, col: 2 },
    ];
    for (let eIdx = 0; eIdx < order.length; eIdx++) {
      const buf = generatedBuffers[order[eIdx]];
      for (let cIdx = 0; cIdx < cells.length; cIdx++) {
        const { row, col } = cells[cIdx];
        const srcX0 = col * CELL_W;
        const srcY0 = row * CELL_H;
        const dstX0 = eIdx * CELL_W;
        const dstY0 = cIdx * CELL_H;
        for (let y = 0; y < CELL_H; y++) {
          for (let x = 0; x < CELL_W; x++) {
            const si = ((srcY0 + y) * WIDTH + (srcX0 + x)) * 4;
            const di = ((dstY0 + y) * stripW + (dstX0 + x)) * 4;
            const sa = buf[si + 3] / 255;
            strip[di] = Math.round(buf[si] * sa + strip[di] * (1 - sa));
            strip[di + 1] = Math.round(buf[si + 1] * sa + strip[di + 1] * (1 - sa));
            strip[di + 2] = Math.round(buf[si + 2] * sa + strip[di + 2] * (1 - sa));
            strip[di + 3] = 255;
          }
        }
      }
    }

    const previewPath = path.resolve('public/assets/spex/_hd_preview.png');
    execFileSync(
      'ffmpeg',
      [
        '-v', 'error',
        '-y',
        '-f', 'rawvideo',
        '-pix_fmt', 'rgba',
        '-s', `${stripW}x${stripH}`,
        '-i', '-',
        previewPath,
      ],
      { input: strip, maxBuffer: 64 * 1024 * 1024 }
    );
    console.log(`HD preview saved to ${previewPath}`);
  }
}

main();
