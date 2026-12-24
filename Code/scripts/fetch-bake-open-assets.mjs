#!/usr/bin/env node
/**
 * TENFOLD — CC0 Procedural Paper, Cardboard, Beechwood & Viridian Drafting Mat Texture Baker
 *
 * Bakes 4 seamless-tileable 256x256 micro-textures via `sharp` into public/assets/textures/:
 *  - risograph_grain.webp   (< 20 KB)
 *  - kraft_cardboard.webp   (< 20 KB)
 *  - beechwood_grain.webp   (< 20 KB)
 *  - viridian_mat.webp      (< 20 KB)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CODE_DIR = path.resolve(__dirname, '..');
const OUT_TEX_DIR = path.join(CODE_DIR, 'public', 'assets', 'textures');

const SIZE = 256;
const MAX_BYTES = 20 * 1024;

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/** Deterministic integer hash for seamless tileable 2D value noise. */
function hash2(ix, iy, seed) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Seamless tileable bilinear value noise on [0..period). */
function tileNoise(x, y, period, seed) {
  const fx = (x / SIZE) * period;
  const fy = (y / SIZE) * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const v00 = hash2(x0, y0, seed);
  const v10 = hash2(x1, y0, seed);
  const v01 = hash2(x0, y1, seed);
  const v11 = hash2(x1, y1, seed);

  const a = v00 + (v10 - v00) * sx;
  const b = v01 + (v11 - v01) * sx;
  return a + (b - a) * sy;
}

/** Multi-octave tileable fBm noise in [0, 1]. */
function tileFbm(x, y, basePeriod, seed) {
  return (
    tileNoise(x, y, basePeriod, seed) * 0.55 +
    tileNoise(x, y, basePeriod * 2, seed + 17) * 0.30 +
    tileNoise(x, y, basePeriod * 4, seed + 53) * 0.15
  );
}

/** 1. Risograph archival ivory paper grain & fine halftone tooth (#FAF7F0). */
function buildRisographGrain() {
  const buf = Buffer.alloc(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const fbm = tileFbm(x, y, 16, 11) - 0.5;
      const micro = (hash2(x, y, 71) - 0.5) * 0.5;
      // Subtle 45-degree risograph ink screen dot rhythm
      const dot = Math.sin((x + y) * (Math.PI / 4)) * Math.sin((x - y) * (Math.PI / 4)) * 2.5;
      // Occasional warm cotton paper fiber fleck
      const fleck = hash2(x, y, 99) > 0.992 ? -14 : 0;

      const delta = fbm * 14 + micro * 10 + dot + fleck;
      const idx = (y * SIZE + x) * 3;
      buf[idx] = clampByte(250 + delta);
      buf[idx + 1] = clampByte(247 + delta * 0.96);
      buf[idx + 2] = clampByte(240 + delta * 1.05);
    }
  }
  return buf;
}

/** 2. Corrugated kraft cardboard fibers & gentle fluting ribs (#C89F72). */
function buildKraftCardboard() {
  const buf = Buffer.alloc(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    // Periodic horizontal corrugated fluting (16 ribs per 256px)
    const flute = Math.sin((y / SIZE) * Math.PI * 2 * 16) * 7.5;
    for (let x = 0; x < SIZE; x++) {
      // Stretched horizontal recycled kraft fiber streaks
      const streak = (tileNoise(x * 0.5, y * 2, 16, 23) - 0.5) * 18;
      const mottling = (tileFbm(x, y, 8, 29) - 0.5) * 16;
      const speckRand = hash2(x, y, 37);
      const speck = speckRand > 0.985 ? -26 : speckRand < 0.01 ? 14 : 0;

      const delta = flute + streak + mottling + speck;
      const idx = (y * SIZE + x) * 3;
      buf[idx] = clampByte(200 + delta);
      buf[idx + 1] = clampByte(159 + delta * 0.85);
      buf[idx + 2] = clampByte(114 + delta * 0.68);
    }
  }
  return buf;
}

/** 3. Warm laser-etched beechwood grain with fine medullary rays (#E3C598). */
function buildBeechwoodGrain() {
  const buf = Buffer.alloc(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const warp = tileFbm(x, y, 4, 41) * 10;
      const ring = Math.sin(((y + warp) / SIZE) * Math.PI * 2 * 10) * 8;
      const fineGrain = (tileNoise(x * 0.25, y * 2, 16, 47) - 0.5) * 14;
      // Beechwood signature short darker flecks (medullary rays)
      const ray = tileNoise(x, y * 4, 32, 59) > 0.84 ? -12 : 0;

      const delta = ring + fineGrain + ray;
      const idx = (y * SIZE + x) * 3;
      buf[idx] = clampByte(227 + delta);
      buf[idx + 1] = clampByte(197 + delta * 0.88);
      buf[idx + 2] = clampByte(152 + delta * 0.72);
    }
  }
  return buf;
}

/** 4. Self-healing architectural viridian drafting mat with crisp grid lines (#1B4D3E). */
function buildViridianMat() {
  const buf = Buffer.alloc(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const tooth = (tileFbm(x, y, 16, 61) - 0.5) * 10 + (hash2(x, y, 67) - 0.5) * 5;
      let r = 27 + tooth * 0.6;
      let g = 77 + tooth * 0.9;
      let b = 62 + tooth * 0.8;

      // Crisp architectural 32px major & 16px minor cutting-mat rule lines
      const onMajor = x % 64 === 0 || y % 64 === 0;
      const onMinor = x % 32 === 0 || y % 32 === 0;
      const onCrossTick =
        (x % 32 === 0 && (y % 8 < 2 || y % 8 > 6)) ||
        (y % 32 === 0 && (x % 8 < 2 || x % 8 > 6));

      if (onMajor) {
        r += 42; g += 56; b += 48;
      } else if (onMinor) {
        r += 22; g += 30; b += 26;
      } else if (onCrossTick) {
        r += 10; g += 15; b += 13;
      }

      const idx = (y * SIZE + x) * 3;
      buf[idx] = clampByte(r);
      buf[idx + 1] = clampByte(g);
      buf[idx + 2] = clampByte(b);
    }
  }
  return buf;
}

async function bakeTexture(name, rawRgb, quality = 76) {
  const outPath = path.join(OUT_TEX_DIR, `${name}.webp`);
  let q = quality;
  let webpBuf = await sharp(rawRgb, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .webp({ quality: q, effort: 6 })
    .toBuffer();

  while (webpBuf.length >= MAX_BYTES && q > 30) {
    q -= 8;
    webpBuf = await sharp(rawRgb, { raw: { width: SIZE, height: SIZE, channels: 3 } })
      .webp({ quality: q, effort: 6 })
      .toBuffer();
  }

  if (webpBuf.length >= MAX_BYTES) {
    throw new Error(`Texture ${name}.webp exceeded 20 KB budget (${webpBuf.length} bytes)`);
  }

  await fs.writeFile(outPath, webpBuf);
  console.log(`  [OK] ${(name + '.webp').padEnd(24)} -> ${(webpBuf.length / 1024).toFixed(2)} KB (q=${q})`);
  return webpBuf.length;
}

async function main() {
  await fs.mkdir(OUT_TEX_DIR, { recursive: true });
  console.log('=== TENFOLD CC0 Procedural Micro-Texture Baker ===');

  let total = 0;
  total += await bakeTexture('risograph_grain', buildRisographGrain(), 74);
  total += await bakeTexture('kraft_cardboard', buildKraftCardboard(), 76);
  total += await bakeTexture('beechwood_grain', buildBeechwoodGrain(), 78);
  total += await bakeTexture('viridian_mat', buildViridianMat(), 80);

  console.log(`Done! 4 seamless CC0 textures baked (${(total / 1024).toFixed(2)} KB total).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
