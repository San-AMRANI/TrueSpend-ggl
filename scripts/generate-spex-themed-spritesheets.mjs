#!/usr/bin/env node
/**
 * Generates pixel-exact 8x11 (1536x2288) RGBA WebP animated spritesheets for all
 * 5 non-vintage Spex theme editions (light, kyoto, dark, terminal, tokyo) from the
 * master Vintage spritesheet (`public/assets/aistudio/SPEX-spritesheet-v2_cbf6b027.png`).
 *
 * Uses smooth, continuous multi-zone HSV material classification (shell, glowing eyes/core,
 * green wings/cuffs, terracotta visor/shoulders/hands, dark seams) so all 76 animation frames
 * (9 motion loops + 16-angle gaze) stay 100% aligned with zero jitter or halo seams.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const WIDTH = 1536;
const HEIGHT = 2288;
const CELL_W = 192;
const CELL_H = 208;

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
 * Compute continuous material weights for a single pixel from the Vintage master sheet.
 * Returns normalized weights: { shell, glow, orange, green, dark }
 */
function classifyVintagePixel(h, s, v) {
  // 1. Forest-green wings, wrist cuffs, inner clockwork dial (H ~ 66..180, S > 0.14)
  const wGreenHue =
    smoothstep(56, 76, h) * (1 - smoothstep(168, 195, h));
  const wGreen = wGreenHue * smoothstep(0.11, 0.24, s) * smoothstep(0.08, 0.18, v);

  // 2. Glowing warm amber-yellow chevron eyes, cheek dots, wing glow lines, bright brass highlight
  // Distinctly bright & yellow-shifted (H ~ 30..62, V > 0.70, S > 0.44)
  const wGlowHue =
    smoothstep(24, 35, h) * (1 - smoothstep(56, 68, h));
  const wGlow =
    wGlowHue *
    smoothstep(0.42, 0.66, s) *
    smoothstep(0.68, 0.86, v) *
    (1 - wGreen);

  // 3. Ivory / parchment ceramic shell (low-to-moderate warm saturation, mid-to-high brightness)
  // Slightly wider saturation window captures warm-shaded shell crevices without orange bleed
  const wShellSat = 1 - smoothstep(0.27, 0.49, s);
  const wShellVal = smoothstep(0.28, 0.52, v);
  const wShell = wShellSat * wShellVal * (1 - wGreen) * (1 - wGlow);

  // 4. Dark seams, visor outlines, earcups, feet, forehead text
  const wDark = (1 - smoothstep(0.15, 0.34, v)) * (1 - wGreen * 0.7) * (1 - wGlow);

  // 5. Burnt-orange / terracotta inner visor face, shoulders, hands, warm brass midtones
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
 * Edition material transformers.
 * Each returns [r, g, b] in 0..1 given original pixel (h, s, v) and material weights.
 */
const EDITIONS = {
  light(h, s, v, w) {
    // Swiss Alabaster: pure cool-white ceramic shell, royal indigo accents & wings,
    // dark navy inner visor, glowing mint-cyan chevron eyes & chest core
    const shell = hsvToRgb(
      224,
      clamp01(s * 0.12 + 0.02),
      clamp01(Math.pow(v, 0.76) * 1.04)
    );
    const glow = hsvToRgb(
      166,
      clamp01(0.48 + s * 0.22),
      clamp01(Math.min(1, v * 1.06 + 0.05))
    );
    const orange = hsvToRgb(
      235,
      clamp01(s * 0.76),
      clamp01(v < 0.48 ? v * 0.66 : v * 0.88)
    );
    const green = hsvToRgb(
      226,
      clamp01(Math.max(0.44, s * 0.92)),
      clamp01(v * 1.30 + 0.06)
    );
    const dark = hsvToRgb(
      230,
      clamp01(s * 0.36),
      clamp01(v * 0.86)
    );

    return [
      shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
      shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
      shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
    ];
  },

  kyoto(h, s, v, w) {
    // Kyoto Matcha & Hinoki: warm washi-stone ceramic shell, botanical sage-green wings/cuffs,
    // warm hinoki wood-cedar accents & deep matcha-slate visor, luminous jade-mint eyes
    const shell = hsvToRgb(
      46,
      clamp01(s * 0.38 + 0.03),
      clamp01(Math.pow(v, 0.90) * 1.01)
    );
    const glow = hsvToRgb(
      146,
      clamp01(0.42 + s * 0.22),
      clamp01(Math.min(1, v * 1.05 + 0.04))
    );
    const isVisorShadow = 1 - smoothstep(0.42, 0.62, v);
    const orangeHue = 28 * (1 - isVisorShadow) + 152 * isVisorShadow;
    const orangeSat = clamp01(s * (0.62 * (1 - isVisorShadow) + 0.38 * isVisorShadow));
    const orangeVal = clamp01(v * (0.86 * (1 - isVisorShadow) + 0.58 * isVisorShadow));
    const orange = hsvToRgb(orangeHue, orangeSat, orangeVal);

    const green = hsvToRgb(
      138,
      clamp01(Math.max(0.36, s * 0.66)),
      clamp01(v * 1.28 + 0.08)
    );
    const dark = hsvToRgb(
      140,
      clamp01(s * 0.28),
      clamp01(v * 0.88)
    );

    return [
      shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
      shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
      shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
    ];
  },

  dark(h, s, v, w) {
    // Midnight Carbon Obsidian: rich dark charcoal-obsidian armor with crisp glossy highlights,
    // electric indigo-violet wings/trim, deep obsidian visor, glowing mint-cyan chevron eyes
    const tShell = clamp01((v - 0.26) / 0.74);
    const carbonV = 0.09 + Math.pow(tShell, 1.75) * 0.29;
    const shell = hsvToRgb(228, clamp01(0.18 + s * 0.10), carbonV);

    const glow = hsvToRgb(
      166,
      clamp01(0.58 + s * 0.22),
      clamp01(Math.min(1, v * 1.08 + 0.06))
    );
    const isShoulderBright = smoothstep(0.54, 0.78, v);
    const orange = hsvToRgb(
      244,
      clamp01(0.34 + isShoulderBright * 0.36),
      clamp01(0.08 + v * (0.24 + isShoulderBright * 0.28))
    );
    const green = hsvToRgb(
      246,
      clamp01(Math.max(0.60, s * 0.94)),
      clamp01(v * 1.50 + 0.12)
    );
    const dark = hsvToRgb(230, clamp01(0.22), clamp01(v * 0.45 + 0.03));

    return [
      shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
      shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
      shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
    ];
  },

  terminal(h, s, v, w) {
    // Amber Quant Radar: matte gunmetal-black stealth chassis, pitch-black visor,
    // intense phosphor amber-gold eyes & trim, tactical radar-emerald accents
    const tShell = clamp01((v - 0.26) / 0.74);
    const gunmetalV = 0.08 + Math.pow(tShell, 1.8) * 0.26;
    const shell = hsvToRgb(212, clamp01(0.10 + s * 0.06), gunmetalV);

    const glow = hsvToRgb(
      38,
      clamp01(Math.max(0.84, s * 1.08)),
      clamp01(Math.min(1, v * 1.08 + 0.06))
    );
    const isTrimBright = smoothstep(0.56, 0.80, v);
    const orange = hsvToRgb(
      34,
      clamp01(0.14 + isTrimBright * 0.56),
      clamp01(0.04 + v * (0.17 + isTrimBright * 0.36))
    );
    const green = hsvToRgb(
      152,
      clamp01(Math.max(0.52, s * 0.88)),
      clamp01(v * 1.24 + 0.08)
    );
    const dark = hsvToRgb(215, 0.14, clamp01(v * 0.40 + 0.02));

    return [
      shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
      shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
      shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
    ];
  },

  tokyo(h, s, v, w) {
    // Neo-Tokyo Cyber Neon: deep glossy midnight-violet armor, hot neon magenta visor & eyes,
    // electric cyan neon wings & circuitry trim
    const tShell = clamp01((v - 0.26) / 0.74);
    const cyberV = 0.08 + Math.pow(tShell, 1.72) * 0.29;
    const shell = hsvToRgb(244, clamp01(0.32 + s * 0.14), cyberV);

    const glow = hsvToRgb(
      324,
      clamp01(Math.max(0.74, s * 0.98)),
      clamp01(Math.min(1, v * 1.08 + 0.06))
    );
    const orange = hsvToRgb(
      314,
      clamp01(0.50 + s * 0.32),
      clamp01(0.08 + v * 0.54)
    );
    const green = hsvToRgb(
      188,
      clamp01(Math.max(0.84, s * 1.08)),
      clamp01(v * 1.65 + 0.20)
    );
    const dark = hsvToRgb(252, 0.36, clamp01(v * 0.44 + 0.03));

    return [
      shell[0] * w.shell + glow[0] * w.glow + orange[0] * w.orange + green[0] * w.green + dark[0] * w.dark,
      shell[1] * w.shell + glow[1] * w.glow + orange[1] * w.orange + green[1] * w.green + dark[1] * w.dark,
      shell[2] * w.shell + glow[2] * w.glow + orange[2] * w.orange + green[2] * w.green + dark[2] * w.dark,
    ];
  },
};

function main() {
  if (!fs.existsSync(MASTER_PNG)) {
    throw new Error(`Master spritesheet not found: ${MASTER_PNG}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('Decoding master spritesheet...');
  const srcRaw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', MASTER_PNG, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  if (srcRaw.length !== WIDTH * HEIGHT * 4) {
    throw new Error(`Unexpected raw size ${srcRaw.length}, expected ${WIDTH * HEIGHT * 4}`);
  }

  const editionKeys = Object.keys(EDITIONS);
  const generatedBuffers = { vintage: srcRaw };

  for (const key of editionKeys) {
    const t0 = Date.now();
    const transform = EDITIONS[key];
    const out = Buffer.allocUnsafe(srcRaw.length);

    for (let i = 0; i < srcRaw.length; i += 4) {
      const a = srcRaw[i + 3];
      if (a === 0) {
        out[i] = 0;
        out[i + 1] = 0;
        out[i + 2] = 0;
        out[i + 3] = 0;
        continue;
      }
      const r = srcRaw[i] / 255;
      const g = srcRaw[i + 1] / 255;
      const b = srcRaw[i + 2] / 255;
      const [h, s, v] = rgbToHsv(r, g, b);
      const weights = classifyVintagePixel(h, s, v);
      const [nr, ng, nb] = transform(h, s, v, weights);
      out[i] = Math.round(clamp01(nr) * 255);
      out[i + 1] = Math.round(clamp01(ng) * 255);
      out[i + 2] = Math.round(clamp01(nb) * 255);
      out[i + 3] = a;
    }

    generatedBuffers[key] = out;

    const webpPath = path.join(OUT_DIR, `spex-spritesheet-${key}.webp`);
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
        '-quality', '84',
        '-compression_level', '5',
        webpPath,
      ],
      { input: out, maxBuffer: 64 * 1024 * 1024 }
    );

    const bytes = fs.statSync(webpPath).size;
    console.log(`Generated ${webpPath} (${(bytes / 1024).toFixed(0)} KB) in ${Date.now() - t0}ms`);
  }

  // Optional visual verification contact strip if --preview flag passed
  if (process.argv.includes('--preview')) {
    const order = ['vintage', 'light', 'kyoto', 'dark', 'terminal', 'tokyo'];
    const sampleCells = [
      { row: 0, col: 0 }, // idle
      { row: 3, col: 2 }, // waving
      { row: 4, col: 2 }, // jumping
    ];
    const stripW = order.length * CELL_W;
    const stripH = sampleCells.length * CELL_H;
    const strip = Buffer.alloc(stripW * stripH * 4);

    // Fill soft neutral slate-gray backdrop so both light and dark editions stand out clearly
    for (let p = 0; p < strip.length; p += 4) {
      strip[p] = 108;
      strip[p + 1] = 114;
      strip[p + 2] = 128;
      strip[p + 3] = 255;
    }

    for (let eIdx = 0; eIdx < order.length; eIdx++) {
      const buf = generatedBuffers[order[eIdx]];
      for (let cIdx = 0; cIdx < sampleCells.length; cIdx++) {
        const { row, col } = sampleCells[cIdx];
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

    const previewPath = path.resolve('public/assets/spex/_preview_strip.png');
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
    console.log(`Preview strip saved to ${previewPath}`);
  }
}

main();
