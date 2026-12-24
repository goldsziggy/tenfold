#!/usr/bin/env node
/**
 * TENFOLD — Bauhaus Risograph x Papercraft Cutout, Blueprint Portrait & Cover Builder
 *
 * Generates:
 *  1. 15 hinged 5-part 512x512 Bauhaus Risograph SVG cutout sheets -> Assets/raw-svg/<id>.svg
 *  2. Crisp WebP cutout atlases (< 35 KB each) -> public/assets/figuras/<id>.webp
 *  3. CutoutRigManifest JSON files -> public/assets/figuras/<id>.json
 *  4. 15 assembled 440x260 archival blueprint portraits (< 22 KB each) -> public/assets/portraits/<id>.webp
 *     (+ raw portrait SVGs -> Assets/raw-svg/portrait_<id>.svg)
 *  5. 480x720 Bauhaus Pop-Up cover card -> public/assets/cover_2x3.webp
 *  6. Optional Opus audio synthesis (only when audio is missing or --rebuild-audio is passed)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CODE_DIR = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(CODE_DIR, '..');

const OUT_FIGURAS_DIR = path.join(CODE_DIR, 'public', 'assets', 'figuras');
const OUT_PORTRAITS_DIR = path.join(CODE_DIR, 'public', 'assets', 'portraits');
const OUT_AUDIO_DIR = path.join(CODE_DIR, 'public', 'assets', 'audio');
const OUT_ASSETS_DIR = path.join(CODE_DIR, 'public', 'assets');
const RAW_SVG_DIR = path.join(WORKSPACE_ROOT, 'Assets', 'raw-svg');
const AUDIO_LEDGER_DIR = path.join(WORKSPACE_ROOT, 'Assets', 'audio-ledger');

// ============================================================================
// LOCKED BAUHAUS & TEENAGE ENGINEERING RISOGRAPH PALETTE
// ============================================================================
const P = {
  ink: '#1B1B1B',
  inkSoft: '#3A3835',
  orange: '#FF5A1F',
  orangeLight: '#FF8657',
  orangeDark: '#CC3E0E',
  cobalt: '#2563EB',
  cobaltLight: '#5C8FF5',
  cobaltDark: '#1A44A8',
  cream: '#FFFDF6',
  ivory: '#FAF7F0',
  putty: '#DCD8CE',
  puttyLight: '#F0F1F4',
  puttyDark: '#B8B2A4',
  ochre: '#E5A93C',
  ochreBright: '#F6CF65',
  ochreLight: '#F9DC8A',
  ochreDark: '#B57B1B',
  brass: '#D4A44C',
  brassLight: '#EBC978',
  brassDark: '#7A561E',
  forest: '#1B4D3E',
  forestLight: '#2B6E59',
  forestDark: '#103328',
  mint: '#2D936C',
  mintLight: '#6CC08A',
  mintDark: '#1D6B4D',
  scarlet: '#D14124',
  scarletLight: '#E85D3F',
  scarletDark: '#9A2B15',
  beech: '#E3C598',
  beechLight: '#F0D9B5',
  beechMid: '#C89F72',
  beechDark: '#946B40',
  walnut: '#754C29',
  bakelite: '#FAF5E6',
  bakeliteMid: '#EFE7D4',
  bakeliteBevel: '#DDD2B8',
  bakeliteDeep: '#C6B99B',
  sky: '#4A8FE2',
  skyLight: '#7CB3F0',
  skyDark: '#2F68B2',
  indigo: '#5A46C8',
  indigoDark: '#3E2E96',
  magenta: '#D63E8A',
  magentaDark: '#9E2462',
  teal: '#1F8A8A',
  tealDark: '#136060',
  steel: '#D4D9DF',
  steelLight: '#EEF1F4',
  steelDark: '#8F98A3',
  yellow: '#F2C94C',
  yellowDark: '#C99F28',
};

// Standard 5 non-overlapping 512x512 atlas regions
const SLOTS = {
  base_torso: { sx: 16, sy: 16, sw: 224, sh: 224 },
  head_dial: { sx: 264, sy: 16, sw: 232, sh: 224 },
  wing_flap: { sx: 16, sy: 264, sw: 224, sh: 232 },
  fore_limb: { sx: 264, sy: 264, sw: 176, sh: 232 },
  brass_eyelet: { sx: 452, sy: 264, sw: 48, sh: 48 },
};

const LOGICAL_W = 280;
const LOGICAL_H = 280;
const GROUND_Y = 258;
const TORSO_ATTACH_X = 140;
const TORSO_ATTACH_Y = 158;
const TORSO_PIVOT_X = 112;
const TORSO_PIVOT_Y = 112;

/** Convert a local point inside base_torso (0..224) into logical rig space (0..280). */
function torsoJoint(lx, ly) {
  return {
    attachX: TORSO_ATTACH_X - TORSO_PIVOT_X + lx,
    attachY: TORSO_ATTACH_Y - TORSO_PIVOT_Y + ly,
  };
}

// ============================================================================
// SHARED RISOGRAPH, PAPERCRAFT, BAKELITE & BEECHWOOD SVG PRIMITIVES
// ============================================================================

/** Shared SVG <defs> used across both 512x512 cutout sheets and 440x260 portraits. */
function sharedSvgDefs() {
  return `
    <pattern id="riso-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
      <line x1="0" y1="0" x2="0" y2="7" stroke="${P.ink}" stroke-opacity="0.09" stroke-width="1.3"/>
    </pattern>
    <pattern id="riso-dots" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="0.9" fill="${P.ink}" fill-opacity="0.09"/>
      <circle cx="6" cy="6" r="0.9" fill="${P.ink}" fill-opacity="0.07"/>
    </pattern>
    <pattern id="wood-grain" width="18" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-14)">
      <path d="M 0 3 Q 9 1.5, 18 3 M 0 8.5 Q 9 10, 18 8.5" fill="none" stroke="${P.walnut}" stroke-opacity="0.18" stroke-width="1.1"/>
    </pattern>
    <pattern id="paper-fold-grain" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(25)">
      <line x1="0" y1="0" x2="0" y2="10" stroke="${P.ink}" stroke-opacity="0.055" stroke-width="1"/>
    </pattern>
    <linearGradient id="grad-gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${P.ochreBright}"/>
      <stop offset="55%" stop-color="${P.ochre}"/>
      <stop offset="100%" stop-color="${P.ochreDark}"/>
    </linearGradient>
    <linearGradient id="grad-tape" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FCE07A"/>
      <stop offset="60%" stop-color="#F0BF42"/>
      <stop offset="100%" stop-color="#D49A24"/>
    </linearGradient>
    <linearGradient id="grad-brass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${P.brassLight}"/>
      <stop offset="50%" stop-color="${P.brass}"/>
      <stop offset="100%" stop-color="${P.brassDark}"/>
    </linearGradient>
    <linearGradient id="grad-bakelite" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0%" stop-color="${P.cream}"/>
      <stop offset="55%" stop-color="${P.bakelite}"/>
      <stop offset="100%" stop-color="${P.bakeliteMid}"/>
    </linearGradient>
    <linearGradient id="grad-beech" x1="0" y1="0" x2="0.6" y2="1">
      <stop offset="0%" stop-color="${P.beechLight}"/>
      <stop offset="55%" stop-color="${P.beech}"/>
      <stop offset="100%" stop-color="${P.beechMid}"/>
    </linearGradient>
    <linearGradient id="grad-scarlet" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0%" stop-color="${P.scarletLight}"/>
      <stop offset="55%" stop-color="${P.scarlet}"/>
      <stop offset="100%" stop-color="${P.scarletDark}"/>
    </linearGradient>
    <linearGradient id="grad-steel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${P.steelLight}"/>
      <stop offset="55%" stop-color="${P.steel}"/>
      <stop offset="100%" stop-color="${P.steelDark}"/>
    </linearGradient>
  `;
}

/** Refined Ø 3mm antique-brass eyelet rivet (48x48 local space, pivot 24,24). */
function brassEyeletSvg() {
  return `
    <circle cx="24" cy="24" r="6.2" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="1.8"/>
    <circle cx="24" cy="24" r="4.4" fill="none" stroke="${P.brassLight}" stroke-width="0.9" stroke-opacity="0.85"/>
    <path d="M 20.6 21.4 A 4.4 4.4 0 0 1 26.8 20.8" fill="none" stroke="${P.cream}" stroke-width="1.3" stroke-linecap="round"/>
    <circle cx="24" cy="24" r="2.3" fill="${P.brassDark}" stroke="${P.ink}" stroke-width="1"/>
    <circle cx="24.2" cy="24.2" r="1.1" fill="#3D290D"/>
  `;
}

/** Tiny antique-brass mechanical rivet dot for steel/wood joints. */
function rivetDot(cx, cy, r = 2.6) {
  return `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="${P.brass}" stroke="${P.ink}" stroke-width="1.3"/>
    <circle cx="${(cx - r * 0.28).toFixed(1)}" cy="${(cy - r * 0.28).toFixed(1)}" r="${(r * 0.34).toFixed(1)}" fill="${P.cream}"/>
  `;
}

/** Crisp technical-pen text helper. */
function techText(x, y, text, size = 14, fill = P.ink, extra = '') {
  return `<text x="${x}" y="${y}" dy="0.35em" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="${size}" fill="${fill}" text-anchor="middle" ${extra}>${text}</text>`;
}

/** Mono drafting annotation text helper for blueprint portraits. */
function monoLabel(x, y, text, size = 10, fill = P.ink, anchor = 'start') {
  return `<text x="${x}" y="${y}" dy="0.35em" font-family="Courier New, Consolas, monospace" font-weight="700" font-size="${size}" fill="${fill}" text-anchor="${anchor}" letter-spacing="0.4">${text}</text>`;
}

/** Single recessed 3D bakelite domino pip with subtle carved edge catchlight. */
function recessedPip(cx, cy, r = 4.6, color = P.ink) {
  const x = Number(cx.toFixed(1));
  const y = Number(cy.toFixed(1));
  return `
    <circle cx="${(x + 0.7).toFixed(1)}" cy="${(y + 0.8).toFixed(1)}" r="${r}" fill="${P.cream}" fill-opacity="0.8"/>
    <circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="${P.ink}" stroke-width="0.9"/>
    <circle cx="${(x - r * 0.28).toFixed(1)}" cy="${(y - r * 0.28).toFixed(1)}" r="${(r * 0.24).toFixed(1)}" fill="#4A4742" fill-opacity="0.55"/>
  `;
}

/** Draw recessed 3D domino pips cleanly inside a tile quadrant. */
function dominoPips3D(cx, cy, spreadX, count, r = 4.6, color = P.ink, spreadY = spreadX, horizontal6 = false) {
  const sx = spreadX;
  const sy = spreadY;
  const coords = {
    1: [[0, 0]],
    2: [[-sx, -sy], [sx, sy]],
    3: [[-sx, -sy], [0, 0], [sx, sy]],
    4: [[-sx, -sy], [sx, -sy], [-sx, sy], [sx, sy]],
    5: [[-sx, -sy], [sx, -sy], [0, 0], [-sx, sy], [sx, sy]],
    6: horizontal6
      ? [[-sx, -sy], [0, -sy], [sx, -sy], [-sx, sy], [0, sy], [sx, sy]]
      : [[-sx, -sy], [sx, -sy], [-sx, 0], [sx, 0], [-sx, sy], [sx, sy]],
  }[count] || [];
  return coords.map(([dx, dy]) => recessedPip(cx + dx, cy + dy, r, color)).join('');
}

/** Sculpted 3D-beveled cream bakelite domino tile with warm extruded edge & specular rim. */
function bakeliteTile3D(x, y, w, h, rx = 10, dx = 7, dy = 6, opts = {}) {
  const faceFill = opts.faceFill ?? 'url(#grad-bakelite)';
  const sideFill = opts.sideFill ?? P.bakeliteBevel;
  const strokeW = opts.strokeW ?? 2.5;
  const inset = opts.inset ?? 4.5;
  return `
    <!-- 3D extruded bakelite depth slab -->
    <rect x="${x + dx}" y="${y + dy}" width="${w}" height="${h}" rx="${rx}" fill="${sideFill}" stroke="${P.ink}" stroke-width="${strokeW}"/>
    <!-- Side bevel bridge corners -->
    <polygon points="${x + w - rx * 0.3},${y + 2} ${x + w + dx - rx * 0.3},${y + dy + 2} ${x + w + dx - 1},${y + h + dy - rx * 0.4} ${x + w - 1},${y + h - rx * 0.4}" fill="${sideFill}"/>
    <!-- Main front ivory bakelite face -->
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${faceFill}" stroke="${P.ink}" stroke-width="${strokeW}"/>
    <!-- Subtle inner molded bevel rim -->
    <rect x="${x + inset}" y="${y + inset}" width="${w - inset * 2}" height="${h - inset * 2}" rx="${Math.max(3, rx - 3)}" fill="none" stroke="${P.bakeliteDeep}" stroke-opacity="0.55" stroke-width="1.3"/>
    <!-- Top-left polished bakelite specular highlight -->
    <path d="M ${x + rx} ${y + 3.2} L ${x + w - rx} ${y + 3.2}" fill="none" stroke="${P.cream}" stroke-width="2" stroke-linecap="round" stroke-opacity="0.9"/>
  `;
}

/** Brass-inlaid domino center divider bar (horizontal or vertical). */
function bakeliteDivider(x1, y1, x2, y2) {
  return `
    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${P.ink}" stroke-width="3.2" stroke-linecap="round"/>
    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${P.brass}" stroke-width="1.2" stroke-linecap="round"/>
  `;
}

/** Real toothed brass clockwork gear polygon with spokes & center axle. */
function gearSvg(cx, cy, outerR, innerR, teeth = 10, fill = P.ochre, sw = 2) {
  const pts = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.18;
    const a2 = a0 + step * 0.44;
    const a3 = a0 + step * 0.62;
    pts.push(`${(cx + Math.cos(a0) * innerR).toFixed(1)},${(cy + Math.sin(a0) * innerR).toFixed(1)}`);
    pts.push(`${(cx + Math.cos(a1) * outerR).toFixed(1)},${(cy + Math.sin(a1) * outerR).toFixed(1)}`);
    pts.push(`${(cx + Math.cos(a2) * outerR).toFixed(1)},${(cy + Math.sin(a2) * outerR).toFixed(1)}`);
    pts.push(`${(cx + Math.cos(a3) * innerR).toFixed(1)},${(cy + Math.sin(a3) * innerR).toFixed(1)}`);
  }
  const holeR = innerR * 0.62;
  const hubR = innerR * 0.28;
  return `
    <polygon points="${pts.join(' ')}" fill="${fill}" stroke="${P.ink}" stroke-width="${sw}" stroke-linejoin="round"/>
    <circle cx="${cx}" cy="${cy}" r="${holeR.toFixed(1)}" fill="${P.walnut}" stroke="${P.ink}" stroke-width="1.6"/>
    <line x1="${(cx - holeR).toFixed(1)}" y1="${cy}" x2="${(cx + holeR).toFixed(1)}" y2="${cy}" stroke="${fill}" stroke-width="2.6"/>
    <line x1="${cx}" y1="${(cy - holeR).toFixed(1)}" x2="${cx}" y2="${(cy + holeR).toFixed(1)}" stroke="${fill}" stroke-width="2.6"/>
    <circle cx="${cx}" cy="${cy}" r="${hubR.toFixed(1)}" fill="${P.brassLight}" stroke="${P.ink}" stroke-width="1.5"/>
  `;
}

/** Crisp 3D isometric wood/enamel block with front, top, and right faces. */
function isometricCubeSvg(x, y, w, h, dx, dy, frontFill, topFill, sideFill, opts = {}) {
  const sw = opts.sw ?? 2.3;
  const grain = opts.grain ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#wood-grain)"/>` : '';
  const innerBevel = opts.innerBevel
    ? `<rect x="${x + 3.5}" y="${y + 3.5}" width="${w - 7}" height="${h - 7}" rx="2" fill="none" stroke="${P.cream}" stroke-opacity="0.35" stroke-width="1.2"/>`
    : '';
  return `
    <!-- Top isometric face -->
    <polygon points="${x},${y} ${x + dx},${y - dy} ${x + w + dx},${y - dy} ${x + w},${y}" fill="${topFill}" stroke="${P.ink}" stroke-width="${sw}" stroke-linejoin="round"/>
    <!-- Right isometric side face -->
    <polygon points="${x + w},${y} ${x + w + dx},${y - dy} ${x + w + dx},${y + h - dy} ${x + w},${y + h}" fill="${sideFill}" stroke="${P.ink}" stroke-width="${sw}" stroke-linejoin="round"/>
    <!-- Front face -->
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${frontFill}" stroke="${P.ink}" stroke-width="${sw}" stroke-linejoin="round"/>
    ${grain}
    ${innerBevel}
    <line x1="${x + 2}" y1="${y + 2}" x2="${x + w - 2}" y2="${y + 2}" stroke="${P.cream}" stroke-opacity="0.35" stroke-width="1.3"/>
  `;
}

/** Generate a realistic Archimedes spiral carpenter-tape ribbon SVG path + ticks + numbers! */
function spiralTapeTailSvg(cx, cy, showNumbers = true) {
  // Trace a tapering coiled yellow steel tape ribbon from attach point (176,144) curving around (cx,cy)
  const samples = 44;
  const outerPts = [];
  const innerPts = [];
  const tickLines = [];
  const labels = [];

  // Angle runs from start (bottom-right where it meets the body) counter-clockwise around 2.15 turns
  const startTheta = 0.58 * Math.PI;
  const totalTheta = 2.08 * Math.PI * 2;

  for (let i = 0; i <= samples; i++) {
    const t = i / samples; // 0 = base near body, 1 = tight inner coil tip
    const theta = startTheta + t * totalTheta;
    const rOuter = 66 * (1 - 0.78 * t);
    const width = 20 * (1 - 0.56 * t);
    const rInner = Math.max(3, rOuter - width);

    const ox = cx + Math.cos(theta) * rOuter;
    const oy = cy + Math.sin(theta) * rOuter;
    const ix = cx + Math.cos(theta) * rInner;
    const iy = cy + Math.sin(theta) * rInner;

    outerPts.push([ox, oy]);
    innerPts.push([ix, iy]);

    // Millimeter & quarter-inch ruler ticks along outer edge
    if (i > 0 && i < samples - 2) {
      const major = i % 3 === 0;
      const tickLen = major ? width * 0.42 : width * 0.24;
      const tx = cx + Math.cos(theta) * (rOuter - tickLen);
      const ty = cy + Math.sin(theta) * (rOuter - tickLen);
      tickLines.push(
        `<line x1="${ox.toFixed(1)}" y1="${oy.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="${P.ink}" stroke-width="${major ? 1.8 : 1.1}"/>`
      );
    }

    // Place crisp inch numbers 1, 2, 3, 4 on the outer visible coil band
    if (showNumbers && (i === 5 || i === 10 || i === 15 || i === 20)) {
      const num = i / 5;
      const rMid = rOuter - width * 0.58;
      const lx = cx + Math.cos(theta) * rMid;
      const ly = cy + Math.sin(theta) * rMid;
      const rotDeg = ((theta * 180) / Math.PI + 90).toFixed(1);
      labels.push(
        `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" dy="0.35em" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="10.5" fill="${P.ink}" text-anchor="middle" transform="rotate(${rotDeg} ${lx.toFixed(1)} ${ly.toFixed(1)})">${num}</text>`
      );
    }
  }

  // Smooth curved tape band connecting cleanly to torso socket (no bowtie crossing!)
  const ox0 = outerPts[0][0].toFixed(1), oy0 = outerPts[0][1].toFixed(1);
  const ix0 = innerPts[0][0].toFixed(1), iy0 = innerPts[0][1].toFixed(1);
  const collarPoly = `M ${ox0} ${oy0} Q 146 164, 184 154 L 184 134 Q 148 144, ${ix0} ${iy0} Z`;

  const outerPath = outerPts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const innerRev = [...innerPts].reverse().map(([x, y]) => `L ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

  return `
    <!-- Base collar linking tape tail tightly into torso socket -->
    <path d="${collarPoly}" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.4" stroke-linejoin="round"/>
    <!-- Coiled yellow steel tape ribbon -->
    <path d="${outerPath} ${innerRev} Z" fill="url(#grad-tape)" stroke="${P.ink}" stroke-width="2.5" stroke-linejoin="round"/>
    <!-- Subtle paper-grain & metallic sheen along outer coil -->
    <path d="${outerPath} ${innerRev} Z" fill="url(#riso-dots)"/>
    <!-- Crisp black ruler graduation ticks -->
    ${tickLines.join('')}
    <!-- Inch markings 1..4 along coiled tape -->
    ${labels.join('')}
    <!-- Inner curled dark coil core eye -->
    <circle cx="${cx}" cy="${cy}" r="5.5" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2"/>
    ${rivetDot(170, 144, 2.5)}
  `;
}

/** Generate an ivory & brass semicircular protractor wing (left or right). */
function protractorWingSvg(pivotX, pivotY, dir = -1, labelSide = true) {
  // dir = -1 for left wing extending left/down-outward; dir = +1 for right wing extending right
  const rOut = 82;
  const rMid = 64;
  const rIn = 40;
  // Semicircle swept cleanly outward from the shoulder hinge
  const startDeg = dir === -1 ? 115 : -65;
  const endDeg = dir === -1 ? 265 : 85;
  const rad = (d) => (d * Math.PI) / 180;

  const pOutStart = [pivotX + Math.cos(rad(startDeg)) * rOut, pivotY + Math.sin(rad(startDeg)) * rOut];
  const pOutEnd = [pivotX + Math.cos(rad(endDeg)) * rOut, pivotY + Math.sin(rad(endDeg)) * rOut];
  const pInEnd = [pivotX + Math.cos(rad(endDeg)) * rIn, pivotY + Math.sin(rad(endDeg)) * rIn];
  const pInStart = [pivotX + Math.cos(rad(startDeg)) * rIn, pivotY + Math.sin(rad(startDeg)) * rIn];

  const ticks = [];
  const degLabels = [];
  const numSteps = 12; // every 15 degrees from 0 to 180
  for (let i = 0; i <= numSteps; i++) {
    const frac = i / numSteps;
    const deg = startDeg + frac * (endDeg - startDeg);
    const a = rad(deg);
    const major = i % 2 === 0;
    const rTickIn = major ? rOut - 13 : rOut - 7;
    ticks.push(
      `<line x1="${(pivotX + Math.cos(a) * rOut).toFixed(1)}" y1="${(pivotY + Math.sin(a) * rOut).toFixed(1)}" x2="${(pivotX + Math.cos(a) * rTickIn).toFixed(1)}" y2="${(pivotY + Math.sin(a) * rTickIn).toFixed(1)}" stroke="${P.ink}" stroke-width="${major ? 1.8 : 1.1}"/>`
    );
    if (labelSide && major && i > 0 && i < numSteps) {
      const val = i * 15;
      const rTxt = rOut - 21;
      const tx = pivotX + Math.cos(a) * rTxt;
      const ty = pivotY + Math.sin(a) * rTxt;
      degLabels.push(
        `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" dy="0.35em" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="8.2" fill="${P.ink}" text-anchor="middle">${val}°</text>`
      );
    }
  }

  return `
    <!-- Outer semicircular ivory protractor blade -->
    <path d="M ${pOutStart[0].toFixed(1)} ${pOutStart[1].toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${pOutEnd[0].toFixed(1)} ${pOutEnd[1].toFixed(1)} L ${pInEnd[0].toFixed(1)} ${pInEnd[1].toFixed(1)} A ${rIn} ${rIn} 0 0 0 ${pInStart[0].toFixed(1)} ${pInStart[1].toFixed(1)} Z"
          fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.6" stroke-linejoin="round"/>
    <!-- Subtle inner track arc -->
    <path d="M ${(pivotX + Math.cos(rad(startDeg)) * rMid).toFixed(1)} ${(pivotY + Math.sin(rad(startDeg)) * rMid).toFixed(1)} A ${rMid} ${rMid} 0 0 1 ${(pivotX + Math.cos(rad(endDeg)) * rMid).toFixed(1)} ${(pivotY + Math.sin(rad(endDeg)) * rMid).toFixed(1)}"
          fill="none" stroke="${P.brassDark}" stroke-width="1.3" stroke-dasharray="3,2"/>
    <!-- Brass mounting cuff & feathered wood shoulder bracket -->
    <path d="M ${pivotX} ${pivotY} L ${pInStart[0].toFixed(1)} ${pInStart[1].toFixed(1)} A ${rIn} ${rIn} 0 0 1 ${pInEnd[0].toFixed(1)} ${pInEnd[1].toFixed(1)} Z"
          fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M ${pivotX} ${pivotY} L ${(pivotX + Math.cos(rad(startDeg + 18)) * 28).toFixed(1)} ${(pivotY + Math.sin(rad(startDeg + 18)) * 28).toFixed(1)} A 28 28 0 0 1 ${(pivotX + Math.cos(rad(endDeg - 18)) * 28).toFixed(1)} ${(pivotY + Math.sin(rad(endDeg - 18)) * 28).toFixed(1)} Z"
          fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="2"/>
    <!-- Protractor degree ticks & angle labels -->
    ${ticks.join('')}
    ${degLabels.join('')}
    <!-- Brass hinge rivets -->
    ${rivetDot(pivotX + dir * 16, pivotY - 10, 2.3)}
    ${rivetDot(pivotX + dir * 16, pivotY + 12, 2.3)}
    <circle cx="${pivotX}" cy="${pivotY}" r="7.5" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="2.2"/>
    <circle cx="${pivotX}" cy="${pivotY}" r="2.6" fill="${P.ink}"/>
  `;
}

// ============================================================================
// ALL 15 ZONE 1 FIGURA SPECIFICATIONS (BAUHAUS RISOGRAPH & PAPERCRAFT EDITION)
// ============================================================================

const FIGURA_SPECS = [
  // --------------------------------------------------------------------------
  // 1. FLAPKIT — 2-Fold Paper Fox (ORIGAMI)
  // --------------------------------------------------------------------------
  {
    id: 'flapkit',
    name: 'Flapkit',
    family: 'ORIGAMI',
    joints: { head: [148, 94], wing: [56, 146], limb: [134, 154], eyelet: [134, 114] },
    pivots: { head: [60, 134], wing: [170, 136], limb: [56, 36] },
    motion: { torso: 2, head: 7, wing: 12, limb: 10 },
    portraitPose: { tx: 224, ty: 146, scale: 0.94, shadowRx: 78, shadowRy: 12, shadowY: 228 },
    blueprintAnnotations: `
      <line x1="298" y1="62" x2="334" y2="42" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="298" cy="62" r="2.5" fill="${P.scarlet}"/>
      ${monoLabel(338, 42, '2-FOLD EARS', 9.5, P.ink)}
      <line x1="126" y1="124" x2="72" y2="96" stroke="${P.ink}" stroke-width="1.2"/>
      <circle cx="126" cy="124" r="2.5" fill="${P.scarlet}"/>
      ${monoLabel(20, 86, 'VALLEY CREASE', 9.5, P.ink)}
      ${monoLabel(316, 232, 'ORIGAMI FOX · 1/2', 9.5, P.scarlet)}
    `,
    svg: {
      torso: `
        <!-- Multi-faceted scarlet & archival-cream folded cardstock fox body -->
        <polygon points="52,148 96,78 158,92 148,180 68,186" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Lit shoulder paper fold -->
        <polygon points="96,78 158,92 118,144 74,116" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Inner cream cardstock chest bib -->
        <polygon points="118,144 158,92 154,158 128,182" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Deep fold shadow underbelly -->
        <polygon points="52,148 118,144 128,182 68,186" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Risograph paper texture over shadow -->
        <polygon points="52,148 118,144 68,186" fill="url(#riso-hatch)"/>
        <!-- Folded hind leg + dark paper fox sock -->
        <polygon points="64,174 96,170 88,200 62,200" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="62,200 88,200 98,212 58,212" fill="${P.ink}" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="78" y1="172" x2="74" y2="200" stroke="${P.ink}" stroke-width="1.6" stroke-dasharray="4,3"/>
        <!-- Crisp origami fold valley crease lines (2 clean folds, symmetrical!) -->
        <line x1="74" y1="116" x2="148" y2="152" stroke="${P.ink}" stroke-width="1.7" stroke-dasharray="5,3"/>
        <line x1="96" y1="78" x2="128" y2="182" stroke="${P.cream}" stroke-opacity="0.4" stroke-width="1.4"/>
      `,
      head: `
        <!-- Sharp folded origami fox ears -->
        <polygon points="48,116 74,34 106,92" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="62,56 76,94 94,90" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
        <polygon points="94,90 124,28 144,98" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="114,50 122,90 134,90" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Multi-faceted origami fox head & diamond snout -->
        <polygon points="46,118 106,88 184,126 112,162 56,146" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="46,118 106,88 124,122 56,146" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Cream folded lower cheek facet -->
        <polygon points="104,122 184,126 112,162 84,148" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="104,122 184,126 112,162" fill="url(#paper-fold-grain)"/>
        <!-- Sharp black origami nose tip -->
        <polygon points="164,116 184,126 168,136 160,126" fill="${P.ink}"/>
        <!-- Alert folded fox eye -->
        <polygon points="116,108 134,113 122,124 112,118" fill="${P.ink}"/>
        <circle cx="122" cy="114" r="2.3" fill="${P.cream}"/>
        <!-- Cheek crease dash -->
        <line x1="60" y1="134" x2="144" y2="112" stroke="${P.ink}" stroke-width="1.5" stroke-dasharray="4,3"/>
      `,
      wing: `
        <!-- Sweeping bushy 2-fold origami fox tail with cream tip -->
        <polygon points="174,138 118,60 30,86 74,162 156,160" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="174,138 118,60 104,124" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Crisp cream folded tail tip -->
        <polygon points="118,60 30,86 76,120 104,124" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Shadow underside facet -->
        <polygon points="74,162 104,124 174,138 156,160" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Two dashed origami fold creases -->
        <line x1="76" y1="120" x2="168" y2="138" stroke="${P.ink}" stroke-width="1.8" stroke-dasharray="5,3"/>
        <line x1="118" y1="60" x2="74" y2="162" stroke="${P.ink}" stroke-width="1.5" stroke-dasharray="4,3"/>
      `,
      limb: `
        <!-- Folded front fox foreleg & dark paper paw -->
        <polygon points="44,28 70,32 76,78 50,78" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="50,78 76,78 88,94 48,94" fill="${P.ink}" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="56" y1="32" x2="62" y2="78" stroke="${P.ink}" stroke-width="1.5" stroke-dasharray="4,3"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 2. BOATLET — Newspaper Skiff (ORIGAMI)
  // --------------------------------------------------------------------------
  {
    id: 'boatlet',
    name: 'Boatlet',
    family: 'ORIGAMI',
    joints: { head: [154, 122], wing: [112, 128], limb: [108, 152], eyelet: [112, 146] },
    pivots: { head: [44, 124], wing: [112, 178], limb: [54, 30] },
    zOrder: { wing_flap: 1, base_torso: 2, head_dial: 3, fore_limb: 4 },
    motion: { torso: 3, head: 5, wing: 8, limb: 14 },
    portraitPose: { tx: 218, ty: 148, scale: 0.88, shadowRx: 88, shadowRy: 11, shadowY: 226 },
    blueprintAnnotations: `
      <line x1="220" y1="54" x2="292" y2="48" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="220" cy="54" r="2.5" fill="${P.cobalt}"/>
      ${monoLabel(298, 48, 'TWIN EVEN SAILS', 9.5, P.cobalt)}
      <line x1="138" y1="196" x2="72" y2="216" stroke="${P.ink}" stroke-width="1.2"/>
      <circle cx="138" cy="196" r="2.5" fill="${P.cobalt}"/>
      ${monoLabel(18, 232, 'EVEN HULL · 2+2=4', 9.5, P.ink)}
      ${monoLabel(312, 232, 'NEWSPRINT SKIFF', 9.5, P.cobalt)}
    `,
    svg: {
      torso: `
        <!-- Folded archival newspaper boat hull -->
        <polygon points="18,128 206,128 176,196 48,196" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Inner folded newsprint crease shadow -->
        <polygon points="18,128 112,156 206,128 176,196 48,196" fill="${P.puttyLight}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="112,156 206,128 176,196 112,196" fill="url(#riso-hatch)"/>
        <!-- Cobalt Bauhaus waterline stripe -->
        <polygon points="39,174 185,174 176,196 48,196" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Symmetrical miniature newsprint text rules (no backwards glyphs!) -->
        <line x1="42" y1="142" x2="88" y2="148" stroke="${P.ink}" stroke-opacity="0.3" stroke-width="1.8"/>
        <line x1="46" y1="150" x2="90" y2="156" stroke="${P.ink}" stroke-opacity="0.3" stroke-width="1.8"/>
        <line x1="136" y1="148" x2="182" y2="142" stroke="${P.ink}" stroke-opacity="0.3" stroke-width="1.8"/>
        <line x1="134" y1="156" x2="178" y2="150" stroke="${P.ink}" stroke-opacity="0.3" stroke-width="1.8"/>
        <!-- 4 symmetrical brass porthole rivets (2 + 2 even pairs!) -->
        ${rivetDot(72, 185, 4.2)}
        ${rivetDot(96, 185, 4.2)}
        ${rivetDot(128, 185, 4.2)}
        ${rivetDot(152, 185, 4.2)}
        <!-- Folded paper wave keel stand grounded at y=212 -->
        <polygon points="56,196 168,196 156,212 68,212" fill="${P.sky}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="56,196 112,204 168,196 156,212 68,212" fill="${P.skyDark}" fill-opacity="0.35"/>
      `,
      head: `
        <!-- Folded origami newsprint bow mascot + signal orange pennant -->
        <polygon points="34,118 94,76 140,126 66,144" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="94,76 140,126 102,135" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="34,118 94,76 102,135 66,144" fill="url(#paper-fold-grain)"/>
        <!-- Friendly crisp eye & smile -->
        <circle cx="80" cy="111" r="5.5" fill="${P.ink}"/>
        <circle cx="82" cy="109" r="2" fill="${P.cream}"/>
        <path d="M 88 124 Q 98 131 108 122" fill="none" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Signal orange folded pennant -->
        <line x1="74" y1="90" x2="74" y2="40" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="74,42 132,57 74,72" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.4"/>
        <line x1="76" y1="57" x2="116" y2="57" stroke="${P.cream}" stroke-width="1.6" stroke-dasharray="4,3"/>
      `,
      wing: `
        <!-- Classic central origami boat peak & twin newsprint sails -->
        <polygon points="112,26 36,184 112,184" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="112,26 188,184 112,184" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="112,26 188,184 112,184" fill="url(#riso-hatch)"/>
        <!-- Cobalt architectural sail bands -->
        <polygon points="60,126 112,126 112,142 52,142" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2"/>
        <polygon points="112,126 164,126 172,142 112,142" fill="${P.cobaltDark}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Center valley fold spine -->
        <line x1="112" y1="26" x2="112" y2="184" stroke="${P.ink}" stroke-width="2.6"/>
        <line x1="112" y1="56" x2="152" y2="184" stroke="${P.ink}" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="4,3"/>
      `,
      limb: `
        <!-- Stained-beechwood & signal-orange cardstock oar -->
        <rect x="47" y="24" width="14" height="36" rx="4" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="40,58 68,58 74,90 34,90" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="54,58 68,58 74,90 54,90" fill="${P.orangeDark}" fill-opacity="0.45"/>
        <line x1="54" y1="58" x2="54" y2="88" stroke="${P.ink}" stroke-width="1.8"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 3. CRANEFOLD — 1/2 & 1/4 Origami Dragon (ORIGAMI — Reference Board Match!)
  // --------------------------------------------------------------------------
  {
    id: 'cranefold',
    name: 'Cranefold',
    family: 'ORIGAMI',
    joints: { head: [150, 88], wing: [102, 108], limb: [138, 150], eyelet: [112, 118] },
    pivots: { head: [48, 148], wing: [134, 182], limb: [46, 32] },
    motion: { torso: 2, head: 6, wing: 13, limb: 9 },
    portraitPose: { tx: 222, ty: 158, scale: 0.78, shadowRx: 86, shadowRy: 11, shadowY: 236 },
    blueprintAnnotations: `
      <line x1="138" y1="68" x2="86" y2="48" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="138" cy="68" r="2.5" fill="${P.scarlet}"/>
      ${monoLabel(18, 48, 'WING CREASE', 9.5, P.ink)}
      <line x1="274" y1="190" x2="322" y2="212" stroke="${P.ink}" stroke-width="1.2"/>
      <circle cx="274" cy="190" r="2.5" fill="${P.scarlet}"/>
      ${monoLabel(326, 212, 'ORIGAMI DRAGON', 9.5, P.scarlet)}
      ${monoLabel(18, 28, 'FRACTION FOLDS · 1/2 · 1/4', 9.5, P.ink)}
    `,
    svg: {
      torso: `
        <!-- Serrated folded scarlet & cream origami dragon tail -->
        <polygon points="10,110 38,142 26,158 14,138" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="26,158 58,144 68,176 34,174" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="38,142 56,126 58,144" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Multi-faceted origami dragon torso -->
        <polygon points="58,144 122,110 160,86 154,158 110,184 68,176" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Lit dorsal facet & serrated paper spines -->
        <polygon points="58,144 122,110 116,158" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="74,132 88,116 96,126" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2"/>
        <polygon points="98,120 112,102 120,112" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Cream folded chest/belly paper plates -->
        <polygon points="116,158 160,86 156,154 126,178" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="126" y1="142" x2="156" y2="128" stroke="${P.ink}" stroke-width="1.6"/>
        <line x1="122" y1="160" x2="154" y2="146" stroke="${P.ink}" stroke-width="1.6"/>
        <!-- Shadow underbelly facet -->
        <polygon points="68,176 116,158 126,178 110,184" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Sharp folded hind dragon leg & triangular paper talons -->
        <polygon points="70,168 102,164 96,198 68,198" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="68,198 96,198 108,212 62,212" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="96,204 112,212 96,212" fill="${P.ivory}" stroke="${P.ink}" stroke-width="1.8"/>
        <!-- Dashed fold crease line -->
        <line x1="84" y1="138" x2="148" y2="156" stroke="${P.ink}" stroke-width="1.6" stroke-dasharray="5,3"/>
      `,
      head: `
        <!-- Segmented faceted scarlet origami dragon neck -->
        <polygon points="32,154 64,144 96,86 64,96" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="64,96 96,86 108,112 56,148" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="56,148 96,110 108,112 72,152" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Swept-back angular origami horns -->
        <polygon points="82,86 52,32 100,72" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="98,76 84,24 120,70" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="98,76 84,24 106,68" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="1.8"/>
        <!-- Chiseled multi-facet dragon snout & hinged lower jaw -->
        <polygon points="78,78 134,66 192,94 156,112 92,106" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="78,78 134,66 146,92 92,106" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2"/>
        <polygon points="116,106 172,110 148,128 98,118" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Fierce amber origami diamond eye -->
        <polygon points="120,82 140,84 128,96 116,90" fill="${P.ochreBright}" stroke="${P.ink}" stroke-width="1.8"/>
        <circle cx="130" cy="88" r="2.5" fill="${P.ink}"/>
      `,
      wing: `
        <!-- Rear folded crimson wing peak peeking behind -->
        <polygon points="134,182 16,66 86,28 118,120" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.5"/>
        <!-- Iconic front Cranefold wing with 1/2 & 1/4 FOLD crease lines (matching 01_creature_taxonomy.jpg!) -->
        <polygon points="134,182 54,48 206,56 176,174" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="134,182 96,74 206,56 176,174" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="134,182 96,74 148,128" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="96,74 206,56 148,128" fill="url(#paper-fold-grain)"/>
        <!-- Crisp dashed fraction fold crease lines -->
        <line x1="96" y1="74" x2="176" y2="174" stroke="${P.ink}" stroke-width="1.8" stroke-dasharray="5,3"/>
        <line x1="206" y1="56" x2="134" y2="182" stroke="${P.ink}" stroke-width="1.8" stroke-dasharray="5,3"/>
        <line x1="96" y1="74" x2="188" y2="112" stroke="${P.ink}" stroke-opacity="0.45" stroke-width="1.4" stroke-dasharray="4,3"/>
        ${techText(158, 92, '1/2', 17, P.ink)}
        ${techText(144, 146, '1/4', 13.5, P.scarlet)}
        ${techText(146, 160, 'FOLD', 9, P.ink)}
      `,
      limb: `
        <!-- Sharp folded origami front dragon leg & claws -->
        <polygon points="34,24 64,30 78,76 50,82" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="50,82 78,76 86,96 54,96" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="54,96 88,96 98,104 52,104" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 4. TRILING — Right-Triangle Sprinter (TANGRAM)
  // --------------------------------------------------------------------------
  {
    id: 'triling',
    name: 'Triling',
    family: 'TANGRAM',
    joints: { head: [148, 92], wing: [86, 146], limb: [130, 166], eyelet: [114, 134] },
    pivots: { head: [52, 126], wing: [164, 118], limb: [52, 32] },
    motion: { torso: 3, head: 8, wing: 10, limb: 16 },
    portraitPose: { tx: 224, ty: 150, scale: 0.92, shadowRx: 78, shadowRy: 11, shadowY: 230 },
    blueprintAnnotations: `
      ${monoLabel(248, 56, '3-SIDE SPRINTER', 9.5, P.orange)}
      <line x1="248" y1="186" x2="296" y2="186" stroke="${P.ink}" stroke-width="1.2"/>
      <circle cx="248" cy="186" r="2.5" fill="${P.ink}"/>
      ${monoLabel(300, 186, '90° RIGHT ANGLE', 9.5, P.ink)}
      ${monoLabel(20, 228, 'BEECHWOOD TANGRAM · 3', 9.5, P.walnut)}
    `,
    svg: {
      torso: `
        <!-- Stained-beechwood & signal-orange 30-60-90 right-triangle tangram body -->
        <polygon points="44,176 164,176 164,66" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="44,176 164,176 164,66" fill="url(#wood-grain)"/>
        <polygon points="44,176 164,176 112,124" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="44,176 112,124 112,176" fill="${P.orangeDark}" fill-opacity="0.35"/>
        <!-- Crisp carpenter square 90° right-angle notch -->
        <polyline points="142,176 142,154 164,154" fill="none" stroke="${P.cream}" stroke-width="2.6"/>
        <polyline points="142,176 142,154 164,154" fill="none" stroke="${P.ink}" stroke-width="1.2"/>
        <!-- 3 inlaid brass unit dots along hypotenuse (countable 3, flips cleanly!) -->
        ${rivetDot(94, 130, 3.8)}
        ${rivetDot(118, 108, 3.8)}
        ${rivetDot(142, 86, 3.8)}
        <!-- Sprinting stained-beechwood hind triangle leg -->
        <polygon points="62,176 92,176 74,212 52,212" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="62,176 92,176 74,212 52,212" fill="url(#wood-grain)"/>
      `,
      head: `
        <!-- Sleek signal-orange & ochre tangram runner head -->
        <polygon points="42,126 98,62 170,118 74,144" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="98,62 140,94 86,108" fill="${P.ochreBright}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="42,126 98,62 86,108" fill="url(#wood-grain)"/>
        <!-- Crisp Bauhaus circular runner eye -->
        <circle cx="114" cy="108" r="11" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
        <circle cx="117" cy="108" r="5.2" fill="${P.ink}"/>
        <circle cx="119" cy="106" r="2" fill="${P.cream}"/>
      `,
      wing: `
        <!-- Aerodynamic cobalt stained-wood tangram tail fin -->
        <polygon points="164,118 68,72 106,154" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="164,118 68,72 106,154" fill="url(#wood-grain)"/>
        <polygon points="164,118 112,92 106,154" fill="${P.cobaltDark}" fill-opacity="0.35"/>
        <!-- White 45° geometry arc -->
        <path d="M 134 106 A 28 28 0 0 0 132 132" fill="none" stroke="${P.cream}" stroke-width="2"/>
      `,
      limb: `
        <!-- Sprinting front beechwood triangle leg -->
        <polygon points="40,26 68,32 78,68 50,68" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="40,26 68,32 78,68 50,68" fill="url(#wood-grain)"/>
        <polygon points="48,68 84,68 78,78 46,78" fill="${P.ink}" stroke="${P.ink}" stroke-width="2"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 5. TRIGONIX — 7-Piece Tangram Stag (TANGRAM — Reference Board Match!)
  // --------------------------------------------------------------------------
  {
    id: 'trigonix',
    name: 'Trigonix',
    family: 'TANGRAM',
    joints: { head: [144, 96], wing: [56, 124], limb: [142, 152], eyelet: [120, 120] },
    pivots: { head: [56, 148], wing: [164, 124], limb: [48, 30] },
    motion: { torso: 2, head: 6, wing: 9, limb: 12 },
    portraitPose: { tx: 222, ty: 152, scale: 0.88, shadowRx: 88, shadowRy: 11, shadowY: 232 },
    blueprintAnnotations: `
      <!-- Exact 45°, 90°, 135° geometry angle arcs matching 01_creature_taxonomy.jpg! -->
      <path d="M 218 46 A 24 24 0 0 1 238 38" fill="none" stroke="${P.ink}" stroke-width="1.4" stroke-dasharray="3,2"/>
      <line x1="196" y1="50" x2="240" y2="50" stroke="${P.ink}" stroke-width="1.2"/>
      ${monoLabel(172, 42, '45°', 10.5, P.ink)}
      <path d="M 208 106 A 18 18 0 0 1 226 98" fill="none" stroke="${P.ink}" stroke-width="1.4"/>
      ${monoLabel(182, 100, '90°', 10.5, P.ink)}
      <path d="M 280 156 A 20 20 0 0 1 274 178" fill="none" stroke="${P.ink}" stroke-width="1.4"/>
      ${monoLabel(288, 168, '135°', 10.5, P.ink)}
      <line x1="282" y1="204" x2="316" y2="220" stroke="${P.ink}" stroke-width="1.2"/>
      ${monoLabel(320, 220, '7-PIECE TANGRAM', 9.5, P.cobalt)}
    `,
    svg: {
      torso: `
        <!-- 7-Piece Stained Beechwood & Bauhaus Tangram Stag Body (01_creature_taxonomy.jpg) -->
        <!-- Piece 1: Signal Orange rump trapezoid/triangle -->
        <polygon points="34,116 74,116 74,158 34,158" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.5"/>
        <!-- Piece 2: Large Cobalt Blue back right-triangle -->
        <polygon points="74,116 146,88 74,158" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.5"/>
        <!-- Piece 3: Large Stained Beechwood belly right-triangle -->
        <polygon points="74,158 146,88 146,158" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.5"/>
        <!-- Piece 4: Forest Emerald chest diamond/triangle -->
        <polygon points="118,112 162,112 146,158 118,136" fill="${P.forest}" stroke="${P.ink}" stroke-width="2.5"/>
        <!-- Piece 5: Orange front chest wedge -->
        <polygon points="118,136 146,158 122,172" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Woodgrain overlay across all stained wood polygons -->
        <polygon points="34,116 146,88 162,112 146,158 34,158" fill="url(#wood-grain)"/>
        <!-- Subtle white 90° corner marker inside wood piece -->
        <polyline points="134,158 134,146 146,146" fill="none" stroke="${P.cream}" stroke-width="1.8"/>
        <!-- Hind stained-wood tangram leg (emerald thigh + cobalt lower leg) -->
        <polygon points="44,158 76,158 62,188 46,188" fill="${P.forest}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="46,188 64,188 52,212 40,212" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="44,158 76,158 52,212 40,212" fill="url(#wood-grain)"/>
      `,
      head: `
        <!-- Faceted Tangram Stag Neck, Head & Branching Stained-Wood Antlers -->
        <polygon points="40,152 74,98 106,112 72,158" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="74,98 106,112 96,132 62,134" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Signal-orange triangular stag head -->
        <polygon points="74,98 160,104 116,132" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="74,98 160,104 112,116" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="1.8"/>
        <polygon points="40,152 74,98 160,104 116,132 72,158" fill="url(#wood-grain)"/>
        <!-- Alert crisp stag eye -->
        <circle cx="114" cy="110" r="4.6" fill="${P.ink}"/>
        <circle cx="115.5" cy="108.5" r="1.7" fill="${P.cream}"/>
        <!-- Branching Stained-Wood & Emerald Tangram Antlers -->
        <polygon points="82,96 58,34 88,72" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.3"/>
        <polygon points="74,66 46,56 76,78" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="94,94 128,28 116,84" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="2.3"/>
        <polygon points="106,68 144,44 122,78" fill="${P.forest}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="116,52 136,24 128,58" fill="${P.forestLight}" stroke="${P.ink}" stroke-width="2"/>
      `,
      wing: `
        <!-- Sharp beechwood & ochre tangram tail triangle -->
        <polygon points="166,124 124,96 102,136 146,148" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="166,124 124,96 102,136 146,148" fill="url(#wood-grain)"/>
      `,
      limb: `
        <!-- Angular front tangram leg (orange thigh + cobalt/forest hoof aligned to ground) -->
        <polygon points="36,22 64,24 74,60 48,60" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="48,60 74,60 62,88 46,88" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="36,22 74,60 62,88 46,88" fill="url(#wood-grain)"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 6. DECASTAG — 10-Antler Boss Construct (TANGRAM Boss Ace)
  // --------------------------------------------------------------------------
  {
    id: 'decastag',
    name: 'Decastag',
    family: 'TANGRAM',
    joints: { head: [144, 96], wing: [74, 134], limb: [144, 150], eyelet: [120, 120] },
    pivots: { head: [50, 154], wing: [162, 124], limb: [48, 30] },
    motion: { torso: 2, head: 5, wing: 7, limb: 10 },
    portraitPose: { tx: 222, ty: 162, scale: 0.78, shadowRx: 92, shadowRy: 11, shadowY: 236 },
    blueprintAnnotations: `
      <line x1="212" y1="42" x2="144" y2="34" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="212" cy="42" r="2.5" fill="${P.ochre}"/>
      ${monoLabel(20, 34, '10-TINE CROWN (5+5)', 9.5, P.brassDark)}
      ${monoLabel(18, 232, 'ARCHITECT UNA BOSS · 10', 9.5, P.scarlet)}
    `,
    svg: {
      torso: `
        <!-- Regal Stained-Wood Boss Tangram Stag Torso -->
        <polygon points="44,162 118,84 170,108 158,166 54,166" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="44,162 118,84 108,166" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="118,84 170,108 108,166" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="170,108 158,166 108,166" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="44,162 118,84 170,108 158,166 54,166" fill="url(#wood-grain)"/>
        <!-- Inlaid miniature 2x5 Ten-Frame brass badge (10 symmetrical countable pips!) -->
        <rect x="86" y="122" width="58" height="26" rx="4" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="86" y1="135" x2="144" y2="135" stroke="${P.ink}" stroke-width="1.2"/>
        ${[0, 1, 2, 3, 4].map((c) => `
          <circle cx="${92 + c * 11.5}" cy="128.5" r="2.8" fill="${P.scarlet}"/>
          <circle cx="${92 + c * 11.5}" cy="141.5" r="2.8" fill="${P.cobalt}"/>
        `).join('')}
        <!-- Strong walnut & cobalt hind tangram leg -->
        <polygon points="52,166 84,166 70,196 52,196" fill="${P.beechDark}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="52,196 72,196 64,212 46,212" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.4"/>
      `,
      head: `
        <!-- Noble Tangram Stag Neck & Chiseled Golden Head -->
        <polygon points="36,156 74,98 106,116 66,162" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="74,98 166,108 112,138" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="104,102 166,108 134,124" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="36,156 74,98 166,108 112,138 66,162" fill="url(#wood-grain)"/>
        <circle cx="116" cy="112" r="5" fill="${P.ink}"/>
        <circle cx="118" cy="110" r="1.9" fill="${P.ochreBright}"/>
        <!-- 10 GOLDEN-OCHRE GEOMETRIC ANTLER TINES (5 left branch + 5 right branch = 10!) -->
        <!-- Left antler beam + 5 tines -->
        <polygon points="78,98 56,56 74,64 88,96" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="62,72 28,58 64,82" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="58,60 32,34 66,58" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="64,54 54,18 74,52" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="72,56 78,22 84,58" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="76,66 94,42 86,74" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <!-- Right antler beam + 5 tines -->
        <polygon points="94,96 118,54 134,62 106,98" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="110,68 100,32 120,62" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="118,58 124,18 130,56" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="128,58 150,24 136,64" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="132,68 168,46 138,76" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <polygon points="124,80 164,72 130,88" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.1"/>
        <!-- Crown fork jewel rivet -->
        ${rivetDot(90, 92, 3.6)}
      `,
      wing: `
        <!-- Royal emerald & gold tangram mantle tail -->
        <polygon points="168,124 94,64 52,126 118,158" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="168,124 94,64 118,158" fill="${P.forest}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="168,124 94,64 52,126 118,158" fill="url(#wood-grain)"/>
      `,
      limb: `
        <!-- Proud front gold & scarlet tangram leg aligned to ground -->
        <polygon points="36,22 66,24 76,62 50,62" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="50,62 76,62 66,90 48,90" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.5"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 7. PIPCUB — [2|3] Tumbling Domino Pup (DOMINO — Pure Pips, Zero Flipped Text!)
  // --------------------------------------------------------------------------
  {
    id: 'pipcub',
    name: 'Pipcub',
    family: 'DOMINO',
    joints: { head: [152, 108], wing: [52, 134], limb: [138, 166], eyelet: [150, 114] },
    pivots: { head: [50, 132], wing: [168, 134], limb: [50, 28] },
    motion: { torso: 3, head: 8, wing: 15, limb: 14 },
    portraitPose: { tx: 224, ty: 150, scale: 0.94, shadowRx: 80, shadowRy: 11, shadowY: 228 },
    blueprintAnnotations: `
      <line x1="312" y1="74" x2="340" y2="52" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="312" cy="74" r="2.5" fill="${P.orange}"/>
      ${monoLabel(322, 38, '[2|3] FOLDED EARS', 9.5, P.ink)}
      ${monoLabel(20, 32, '3 + 2 = 5 BAKELITE PIPS', 9.5, P.ink)}
      ${monoLabel(324, 230, 'DOMINO PUP', 9.5, P.orange)}
    `,
    svg: {
      torso: `
        <!-- Sculpted 3D-beveled cream bakelite domino pup body ([3|2] = 5 pips!) -->
        ${bakeliteTile3D(42, 102, 122, 76, 13, 7, 6)}
        <!-- Brass-inlaid vertical domino bar -->
        ${bakeliteDivider(103, 108, 103, 172)}
        <!-- Left half: 3 recessed ebony pips | Right half: 2 recessed signal-orange pips -->
        ${dominoPips3D(72, 140, 15, 3, 5.4, P.ink, 14)}
        ${dominoPips3D(134, 140, 13, 2, 5.4, P.orange, 13)}
        <!-- Hind articulated 3D bakelite domino leg -->
        <circle cx="68" cy="176" r="7" fill="${P.bakeliteDeep}" stroke="${P.ink}" stroke-width="2"/>
        ${bakeliteTile3D(52, 176, 28, 32, 7, 4, 4, { inset: 3 })}
        ${recessedPip(66, 192, 3.8, P.ink)}
        <!-- Brass collar band & stud -->
        <rect x="142" y="106" width="12" height="24" rx="4" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2"/>
        ${rivetDot(148, 118, 3.4)}
      `,
      head: `
        <!-- Back floppy folded domino ear ([2] pips clearly visible above crown!) -->
        ${bakeliteTile3D(114, 42, 30, 56, 8, 4, 4, { faceFill: P.bakeliteMid, inset: 3 })}
        ${dominoPips3D(129, 57, 6, 2, 3.3, P.ink, 7)}
        <!-- Cute 3D-beveled bakelite domino pup head -->
        ${bakeliteTile3D(48, 72, 104, 80, 15, 7, 6)}
        <!-- Foreground floppy folded ebony-trim domino ear ([3] pips!) -->
        ${bakeliteTile3D(32, 82, 32, 60, 9, 4, 4, { faceFill: '#2C2A27', sideFill: P.ink, inset: 3 })}
        ${dominoPips3D(48, 112, 6, 3, 3.5, P.cream, 13)}
        <!-- Expressive recessed pip eyes + friendly snout -->
        <circle cx="96" cy="108" r="6.2" fill="${P.ink}"/>
        <circle cx="128" cy="108" r="6.2" fill="${P.ink}"/>
        <circle cx="98" cy="106" r="2.2" fill="${P.cream}"/>
        <circle cx="130" cy="106" r="2.2" fill="${P.cream}"/>
        <!-- Cute rounded bakelite button nose & smile -->
        <rect x="106" y="118" width="15" height="10" rx="4.5" fill="${P.ink}"/>
        <ellipse cx="111" cy="121" rx="3" ry="1.4" fill="${P.cream}" fill-opacity="0.5"/>
        <path d="M 102 136 Q 114 146 126 136" fill="none" stroke="${P.ink}" stroke-width="2.5"/>
      `,
      wing: `
        <!-- Wagging 3D-beveled bakelite domino tile tail -->
        <g transform="rotate(-24 168 134)">
          ${bakeliteTile3D(106, 112, 64, 28, 8, 4, 4, { inset: 3 })}
          ${bakeliteDivider(138, 115, 138, 137)}
          ${recessedPip(122, 126, 4.2, P.ink)}
          ${recessedPip(154, 126, 4.2, P.orange)}
        </g>
      `,
      limb: `
        <!-- Articulated 3D front domino pup paw -->
        <circle cx="50" cy="28" r="6.5" fill="${P.bakeliteDeep}" stroke="${P.ink}" stroke-width="2"/>
        ${bakeliteTile3D(34, 24, 30, 50, 9, 4, 4, { inset: 3 })}
        ${dominoPips3D(49, 49, 5, 2, 3.6, P.ink, 10)}
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 8. SNAKEEYES — [1|1] Twin-Pip Viper (DOMINO)
  // --------------------------------------------------------------------------
  {
    id: 'snakeeyes',
    name: 'Snakeeyes',
    family: 'DOMINO',
    joints: { head: [144, 90], wing: [54, 154], limb: [126, 180], eyelet: [144, 92] },
    pivots: { head: [50, 132], wing: [168, 136], limb: [56, 26] },
    motion: { torso: 3, head: 9, wing: 12, limb: 7 },
    portraitPose: { tx: 214, ty: 152, scale: 0.90, shadowRx: 88, shadowRy: 11, shadowY: 230 },
    blueprintAnnotations: `
      <line x1="242" y1="96" x2="152" y2="54" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="242" cy="96" r="2.5" fill="${P.scarlet}"/>
      ${monoLabel(20, 52, '[1|1] VIPER HOOD', 9.5, P.forest)}
      ${monoLabel(20, 28, 'DOUBLE-ONE TILES · 1+1=2', 9.5, P.forest)}
    `,
    svg: {
      torso: `
        <!-- Lower coiled 3D Forest Emerald & Cream Bakelite [1|1] Domino -->
        ${bakeliteTile3D(40, 148, 128, 56, 12, 7, 6, { faceFill: P.forest, sideFill: P.forestDark, inset: 4 })}
        <rect x="52" y="156" width="104" height="40" rx="8" fill="url(#grad-bakelite)" stroke="${P.ink}" stroke-width="2.2"/>
        ${bakeliteDivider(104, 158, 104, 194)}
        ${recessedPip(78, 176, 6.8, P.forest)}
        ${recessedPip(130, 176, 6.8, P.forest)}
        <!-- Rising upper 3D emerald domino coil -->
        ${bakeliteTile3D(82, 86, 76, 66, 11, 7, 6, { faceFill: P.forest, sideFill: P.forestDark, inset: 4 })}
        <rect x="92" y="95" width="56" height="48" rx="7" fill="url(#grad-bakelite)" stroke="${P.ink}" stroke-width="2.2"/>
        ${recessedPip(120, 119, 7.2, P.scarlet)}
        <!-- Brass hinge pin linking coils -->
        ${rivetDot(96, 148, 3.2)}
        ${rivetDot(144, 148, 3.2)}
      `,
      head: `
        <!-- Cobra-Hood 3D Emerald & Ivory Domino Head -->
        ${bakeliteTile3D(44, 70, 106, 74, 14, 7, 6, { faceFill: P.forest, sideFill: P.forestDark, inset: 4 })}
        <rect x="54" y="80" width="86" height="54" rx="9" fill="url(#grad-bakelite)" stroke="${P.ink}" stroke-width="2.2"/>
        ${bakeliteDivider(97, 82, 97, 132)}
        <!-- Iconic glowing [1|1] Snake-Eyes pips -->
        ${recessedPip(75, 107, 8.2, P.ink)}
        <circle cx="77" cy="104" r="2.8" fill="${P.ochreBright}"/>
        ${recessedPip(119, 107, 8.2, P.ink)}
        <circle cx="121" cy="104" r="2.8" fill="${P.ochreBright}"/>
        <!-- Crisp forked scarlet paper tongue -->
        <polyline points="154,116 188,116 204,104" fill="none" stroke="${P.scarlet}" stroke-width="3.2" stroke-linecap="round"/>
        <polyline points="188,116 204,128" fill="none" stroke="${P.scarlet}" stroke-width="3.2" stroke-linecap="round"/>
      `,
      wing: `
        <!-- Curling 3D bakelite rattle domino tail -->
        <g transform="rotate(-18 168 136)">
          ${bakeliteTile3D(78, 94, 92, 42, 10, 5, 5, { faceFill: P.forest, sideFill: P.forestDark, inset: 3 })}
          <rect x="88" y="102" width="72" height="26" rx="6" fill="url(#grad-bakelite)" stroke="${P.ink}" stroke-width="2"/>
          ${bakeliteDivider(124, 104, 124, 126)}
          ${recessedPip(106, 115, 4.8, P.ink)}
          ${recessedPip(142, 115, 4.8, P.ink)}
        </g>
      `,
      limb: `
        <!-- Low ground-glide bakelite domino tile -->
        ${bakeliteTile3D(30, 16, 70, 26, 8, 4, 4, { inset: 3 })}
        ${bakeliteDivider(65, 19, 65, 39)}
        ${recessedPip(48, 29, 4, P.forest)}
        ${recessedPip(82, 29, 4, P.forest)}
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 9. CLACKSTACK — Articulated Domino Golem (DOMINO — Reference Board Match!)
  // --------------------------------------------------------------------------
  {
    id: 'clackstack',
    name: 'Clackstack',
    family: 'DOMINO',
    joints: { head: [112, 70], wing: [56, 86], limb: [168, 86], eyelet: [112, 114] },
    pivots: { head: [112, 162], wing: [162, 46], limb: [34, 42] },
    motion: { torso: 2, head: 4, wing: 10, limb: 11 },
    portraitPose: { tx: 220, ty: 150, scale: 0.90, shadowRx: 82, shadowRy: 12, shadowY: 230 },
    blueprintAnnotations: `
      <line x1="258" y1="64" x2="316" y2="48" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="258" cy="64" r="2.5" fill="${P.ink}"/>
      ${monoLabel(320, 48, 'BAKELITE', 9.5, P.ink)}
      ${monoLabel(320, 60, 'DOMINO TILES', 9.5, P.ink)}
      <line x1="254" y1="192" x2="322" y2="212" stroke="${P.ink}" stroke-width="1.2"/>
      <circle cx="254" cy="192" r="2.5" fill="${P.brass}"/>
      ${monoLabel(326, 212, 'PIVOT JOINTS', 9.5, P.brassDark)}
      ${monoLabel(20, 32, 'CHEST SUM: 4 + 6 = 10', 9.5, P.ink)}
    `,
    svg: {
      torso: `
        <!-- Articulated 3D-Beveled Bakelite Domino Golem Torso (matching 01_creature_taxonomy.jpg!) -->
        <!-- Upper horizontal 3D domino slab [2|2] = 4 pips -->
        ${bakeliteTile3D(56, 66, 108, 44, 10, 8, 6)}
        ${bakeliteDivider(110, 72, 110, 104)}
        ${dominoPips3D(83, 88, 12, 2, 4.5, P.ink, 9)}
        ${dominoPips3D(137, 88, 12, 2, 4.5, P.ink, 9)}
        <!-- Lower horizontal 3D domino slab [3|3] = 6 pips (4 + 6 = 10 total!) -->
        ${bakeliteTile3D(56, 112, 108, 46, 10, 8, 6)}
        ${bakeliteDivider(110, 118, 110, 152)}
        ${dominoPips3D(83, 135, 13, 3, 4.5, P.ink, 10)}
        ${dominoPips3D(137, 135, 13, 3, 4.5, P.ink, 10)}
        <!-- Articulated hip pivot joints -->
        <circle cx="80" cy="162" r="7" fill="${P.bakeliteDeep}" stroke="${P.ink}" stroke-width="2.2"/>
        <circle cx="144" cy="162" r="7" fill="${P.bakeliteDeep}" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Left articulated 3D domino leg ([2|1]) -->
        ${bakeliteTile3D(58, 162, 40, 46, 8, 6, 5, { inset: 3.5 })}
        ${bakeliteDivider(62, 185, 94, 185)}
        ${dominoPips3D(78, 174, 8, 2, 3.4, P.ink, 5)}
        ${recessedPip(78, 197, 3.6, P.ink)}
        <!-- Right articulated 3D domino leg ([2|2]) -->
        ${bakeliteTile3D(122, 162, 40, 46, 8, 6, 5, { inset: 3.5 })}
        ${bakeliteDivider(126, 185, 158, 185)}
        ${dominoPips3D(142, 174, 8, 2, 3.4, P.ink, 5)}
        ${dominoPips3D(142, 197, 8, 2, 3.4, P.ink, 5)}
      `,
      head: `
        <!-- Sculpted 3D-Beveled Square Bakelite Domino Golem Head (01_creature_taxonomy.jpg & 02_opten_battle.jpg!) -->
        ${bakeliteTile3D(74, 88, 72, 70, 12, 9, 7)}
        <!-- Top face single accent pip on bevel edge -->
        <ellipse cx="114" cy="94" rx="4.5" ry="2.2" fill="${P.bakeliteDeep}" fill-opacity="0.5"/>
        <!-- Expressive recessed pip eyes & horizontal divider-bar mouth -->
        ${recessedPip(95, 114, 5.8, P.ink)}
        ${recessedPip(125, 114, 5.8, P.ink)}
        ${bakeliteDivider(88, 136, 132, 136)}
      `,
      wing: `
        <!-- Heavy Articulated 3D-Beveled Rear Bakelite Domino Arm ([2|3]) -->
        <g transform="rotate(14 162 46)">
          <!-- Circular pivot shoulder joint -->
          <circle cx="152" cy="46" r="10" fill="${P.bakeliteBevel}" stroke="${P.ink}" stroke-width="2.4"/>
          ${rivetDot(152, 46, 3.4)}
          ${bakeliteTile3D(114, 34, 44, 96, 9, 6, 5, { inset: 3.5 })}
          ${bakeliteDivider(118, 82, 154, 82)}
          ${dominoPips3D(136, 58, 9, 2, 4.1, P.ink, 11)}
          ${dominoPips3D(136, 106, 9, 3, 4.1, P.ink, 11)}
          <!-- Blocky domino fist cap -->
          ${bakeliteTile3D(116, 132, 38, 22, 6, 5, 4, { inset: 2.5 })}
        </g>
      `,
      limb: `
        <!-- Heavy Articulated 3D-Beveled Front Bakelite Domino Fist Arm ([2|3]) -->
        <g transform="rotate(-10 34 42)">
          <circle cx="34" cy="42" r="10" fill="${P.bakeliteBevel}" stroke="${P.ink}" stroke-width="2.4"/>
          ${rivetDot(34, 42, 3.4)}
          ${bakeliteTile3D(24, 30, 44, 96, 9, 7, 5, { inset: 3.5 })}
          ${bakeliteDivider(28, 78, 64, 78)}
          ${dominoPips3D(46, 54, 9, 2, 4.1, P.ink, 11)}
          ${dominoPips3D(46, 102, 9, 3, 4.1, P.ink, 11)}
          <!-- Blocky domino fist cap -->
          ${bakeliteTile3D(26, 128, 38, 22, 6, 6, 4, { inset: 2.5 })}
        </g>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 10. TAPELASH — Tape-Measure Chameleon (METROLOG — Reference Board Match!)
  // --------------------------------------------------------------------------
  {
    id: 'tapelash',
    name: 'Tapelash',
    family: 'METROLOG',
    joints: { head: [154, 114], wing: [56, 144], limb: [140, 158], eyelet: [112, 128] },
    pivots: { head: [44, 126], wing: [176, 144], limb: [48, 30] },
    motion: { torso: 2, head: 7, wing: 10, limb: 12 },
    portraitPose: { tx: 204, ty: 150, scale: 0.88, shadowRx: 106, shadowRy: 12, shadowY: 230 },
    blueprintAnnotations: `
      <!-- Exact drafting callouts matching 01_creature_taxonomy.jpg & 04_figura_folio.jpg -->
      <line x1="306" y1="154" x2="334" y2="112" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="306" cy="154" r="2.5" fill="${P.ochre}"/>
      ${monoLabel(338, 106, 'UNCOILING', 9.5, P.ink)}
      ${monoLabel(338, 118, '1-5" TONGUE', 9.5, P.brassDark)}
      <line x1="202" y1="132" x2="236" y2="54" stroke="${P.ink}" stroke-width="1.2"/>
      <circle cx="202" cy="132" r="2.5" fill="${P.ink}"/>
      ${monoLabel(240, 54, 'STEEL TAPE CASING', 9.5, P.ink)}
      ${monoLabel(20, 32, 'COILED 1-4" TAIL · METROLOG', 9.5, P.brassDark)}
    `,
    svg: {
      torso: `
        <!-- Sawtooth dorsal chameleon crest ridge along curved back (04_figura_folio.jpg!) -->
        <polygon points="62,118 70,104 78,110 86,94 96,100 106,86 116,94 128,84 138,94 148,90 156,104"
                 fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.2" stroke-linejoin="round"/>
        <!-- Riveted golden-yellow steel chameleon armor torso -->
        <path d="M 48 164 C 46 92, 110 74, 164 106 L 166 168 Q 108 176 52 168 Z"
              fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Top sunlit steel armor sheen & lower panel seam -->
        <path d="M 56 134 C 66 98, 114 84, 158 108 L 160 124 C 118 102, 72 114, 54 146 Z"
              fill="${P.ochreLight}" fill-opacity="0.55"/>
        <path d="M 52 152 Q 108 164 165 152 L 166 168 Q 108 176 52 168 Z"
              fill="${P.ochreDark}" fill-opacity="0.65" stroke="${P.ink}" stroke-width="1.8"/>
        <!-- Circular carpenter tape-measure drum housing on flank (01_creature_taxonomy.jpg!) -->
        <circle cx="112" cy="128" r="36" fill="#2A2927" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Black & white inch graduation ring around drum -->
        <circle cx="112" cy="128" r="30" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
        ${Array.from({ length: 16 }, (_, i) => {
          const a = (i * Math.PI * 2) / 16;
          const r1 = 30;
          const r2 = i % 2 === 0 ? 23.5 : 26;
          return `<line x1="${(112 + Math.cos(a) * r1).toFixed(1)}" y1="${(128 + Math.sin(a) * r1).toFixed(1)}" x2="${(112 + Math.cos(a) * r2).toFixed(1)}" y2="${(128 + Math.sin(a) * r2).toFixed(1)}" stroke="${P.ink}" stroke-width="${i % 2 === 0 ? 1.8 : 1.1}"/>`;
        }).join('')}
        <!-- Inner recessed golden steel drum & dark belt clip -->
        <circle cx="112" cy="128" r="22" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.2"/>
        <rect x="101" y="109" width="22" height="38" rx="6" fill="#262523" stroke="${P.ink}" stroke-width="2"/>
        <circle cx="112" cy="128" r="7.5" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="1.8"/>
        <!-- Armor plate rivets -->
        ${rivetDot(66, 134, 2.4)}
        ${rivetDot(72, 152, 2.4)}
        ${rivetDot(154, 132, 2.4)}
        <!-- Segmented riveted mechanical rear chameleon leg grounded at y=212 -->
        <path d="M 58 158 L 84 158 L 90 184 L 74 198 L 92 206 L 86 212 L 54 212 L 52 204 L 66 196 L 56 178 Z"
              fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.5" stroke-linejoin="round"/>
        <circle cx="72" cy="166" r="6" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="1.8"/>
        <circle cx="70" cy="186" r="5" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="1.6"/>
      `,
      head: `
        <!-- Angular Mechanical Chameleon Helmet Head (04_figura_folio.jpg!) -->
        <polygon points="34,138 56,68 124,104 114,148 42,152" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Lit casque crest bevel facet -->
        <polygon points="56,68 104,94 64,116 44,104" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Serrated chin plate ridge -->
        <polyline points="48,152 60,158 68,151 78,157 88,150 98,155" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2" stroke-linejoin="round"/>
        <!-- Expressive Mechanical Brass Eye Dial -->
        <circle cx="84" cy="110" r="20" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="2.5"/>
        <circle cx="84" cy="110" r="14.5" fill="${P.ivory}" stroke="${P.ink}" stroke-width="1.8"/>
        ${Array.from({ length: 12 }, (_, i) => {
          const a = (i * Math.PI * 2) / 12;
          return `<line x1="${(84 + Math.cos(a) * 14.2).toFixed(1)}" y1="${(110 + Math.sin(a) * 14.2).toFixed(1)}" x2="${(84 + Math.cos(a) * 11.2).toFixed(1)}" y2="${(110 + Math.sin(a) * 11.2).toFixed(1)}" stroke="${P.ink}" stroke-width="1.2"/>`;
        }).join('')}
        <circle cx="85" cy="110" r="8.5" fill="${P.ochreBright}" stroke="${P.ink}" stroke-width="1.8"/>
        <circle cx="86" cy="110" r="4.6" fill="${P.ink}"/>
        <circle cx="87.8" cy="108.2" r="1.8" fill="${P.cream}"/>
        ${rivetDot(52, 126, 2.3)}
        ${rivetDot(60, 82, 2.2)}
        <!-- Uncoiling Golden Steel Carpenter Tape-Measure Tongue (1 2 3 4 5 + silver hook!) -->
        <rect x="98" y="128" width="114" height="23" rx="1.5" fill="url(#grad-tape)" stroke="${P.ink}" stroke-width="2.5"/>
        <line x1="100" y1="147.5" x2="210" y2="147.5" stroke="${P.ochreDark}" stroke-width="2"/>
        <!-- Crisp millimeter & inch ticks + 1 2 3 4 5 numerals -->
        ${Array.from({ length: 22 }, (_, i) => {
          const x = 104 + i * 5;
          const major = i % 4 === 2;
          const half = i % 2 === 0;
          const len = major ? 9 : half ? 6 : 3.8;
          return `<line x1="${x}" y1="128" x2="${x}" y2="${128 + len}" stroke="${P.ink}" stroke-width="${major ? 1.8 : 1.1}"/>`;
        }).join('')}
        ${[1, 2, 3, 4, 5].map((n, i) => techText(114 + i * 20, 143, String(n), 10.5, P.ink)).join('')}
        <!-- Bent silver steel end-hook with brass rivets -->
        <path d="M 210 126 L 222 126 L 222 158 L 214 158 L 214 151 L 210 151 Z" fill="url(#grad-steel)" stroke="${P.ink}" stroke-width="2.4" stroke-linejoin="round"/>
        <circle cx="215" cy="134" r="1.8" fill="${P.brassDark}"/>
        <circle cx="215" cy="144" r="1.8" fill="${P.brassDark}"/>
      `,
      wing: `
        <!-- Authentic Coiled Yellow Steel Tape-Measure Spiral Tail with 1 2 3 4 ticks! -->
        ${spiralTapeTailSvg(106, 122, true)}
      `,
      limb: `
        <!-- Segmented Riveted Mechanical Front Chameleon Leg -->
        <path d="M 36 22 L 62 24 L 68 50 L 82 72 L 96 80 L 90 88 L 62 88 L 54 78 L 46 56 L 38 44 Z"
              fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.5" stroke-linejoin="round"/>
        <circle cx="48" cy="30" r="6.5" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="1.8"/>
        <circle cx="58" cy="56" r="5.5" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="1.8"/>
        ${rivetDot(72, 78, 2.2)}
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 11. METROWL — Protractor & Pendulum Owl (METROLOG — Reference Board Match!)
  // --------------------------------------------------------------------------
  {
    id: 'metrowl',
    name: 'Metrowl',
    family: 'METROLOG',
    joints: { head: [112, 84], wing: [58, 118], limb: [166, 118], eyelet: [112, 134] },
    pivots: { head: [112, 152], wing: [168, 118], limb: [22, 108] },
    zOrder: { wing_flap: 1, base_torso: 2, fore_limb: 3, head_dial: 4 },
    motion: { torso: 2, head: 6, wing: 12, limb: 12 },
    portraitPose: { tx: 220, ty: 152, scale: 0.90, shadowRx: 78, shadowRy: 11, shadowY: 232 },
    blueprintAnnotations: `
      <line x1="258" y1="68" x2="314" y2="48" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="258" cy="68" r="2.5" fill="${P.brass}"/>
      ${monoLabel(318, 48, 'PROTRACTOR HEAD', 9.5, P.ink)}
      <line x1="226" y1="204" x2="318" y2="232" stroke="${P.ink}" stroke-width="1.2"/>
      <circle cx="226" cy="204" r="2.5" fill="${P.ochre}"/>
      ${monoLabel(322, 232, 'PENDULUM CORE', 9.5, P.brassDark)}
      ${monoLabel(18, 30, '0°..180° CLOCKWORK WINGS', 9.5, P.walnut)}
    `,
    svg: {
      torso: `
        <!-- Layered Stained-Beechwood Tail Feathers (grounded cleanly at y=212) -->
        <polygon points="86,184 112,212 138,184" fill="${P.beechDark}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="94,186 112,208 130,186" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Sculpted Beechwood & Walnut Owl Body -->
        <ellipse cx="112" cy="138" rx="58" ry="60" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="2.6"/>
        <ellipse cx="112" cy="138" rx="58" ry="60" fill="url(#wood-grain)"/>
        <!-- Dark walnut clockwork chest recess with brass bezel -->
        <ellipse cx="112" cy="142" rx="44" ry="44" fill="${P.walnut}" stroke="${P.ink}" stroke-width="2.4"/>
        <ellipse cx="112" cy="142" rx="40" ry="40" fill="none" stroke="${P.brass}" stroke-width="1.6" stroke-dasharray="4,3"/>
        <!-- 3 Real Interlocking Toothed Brass Clockwork Gears! -->
        ${gearSvg(92, 128, 17, 13, 10, P.ochre, 1.8)}
        ${gearSvg(130, 126, 16, 12, 9, P.ochreBright, 1.8)}
        ${gearSvg(112, 112, 12, 9, 8, P.brass, 1.6)}
        <!-- Swinging Brass Pendulum Core + subtle arc ticks -->
        <path d="M 88 168 A 32 32 0 0 0 136 168" fill="none" stroke="${P.beechLight}" stroke-opacity="0.55" stroke-width="1.4" stroke-dasharray="3,2"/>
        <line x1="112" y1="132" x2="112" y2="168" stroke="${P.brassLight}" stroke-width="3.2"/>
        <line x1="112" y1="132" x2="112" y2="168" stroke="${P.ink}" stroke-width="1.4"/>
        <circle cx="112" cy="168" r="12" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.4"/>
        <circle cx="108" cy="164" r="3.5" fill="${P.cream}" fill-opacity="0.7"/>
        <!-- Carved Wooden Owl Talons -->
        <polygon points="78,194 96,194 100,210 74,210" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.2"/>
        <polygon points="128,194 146,194 150,210 124,210" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.2"/>
      `,
      head: `
        <!-- Wide Feathered Beechwood Owl Head (01_creature_taxonomy.jpg!) -->
        <path d="M 56 122 A 56 54 0 0 1 168 122 Q 168 164 112 164 Q 56 164 56 122 Z"
              fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.6"/>
        <path d="M 56 122 A 56 54 0 0 1 168 122 Q 168 164 112 164 Q 56 164 56 122 Z" fill="url(#wood-grain)"/>
        <!-- Swept Wood-Cutout Ear Tufts -->
        <polygon points="64,86 44,50 96,74" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="62,74 52,58 84,74" fill="${P.beechLight}" stroke="${P.ink}" stroke-width="1.6"/>
        <polygon points="160,86 180,50 128,74" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="162,74 172,58 140,74" fill="${P.beechLight}" stroke="${P.ink}" stroke-width="1.6"/>
        <!-- Subtle Feathered Ivory Collar Arch with fine protractor degree dots -->
        <path d="M 74 146 Q 112 168 150 146 Q 112 156 74 146 Z" fill="${P.ivory}" stroke="${P.ink}" stroke-width="1.8"/>
        ${[0, 1, 2, 3, 4].map((i) => {
          const x = 88 + i * 12;
          const y = 152 + Math.sin((i / 4) * Math.PI) * 5;
          return `<circle cx="${x}" cy="${y.toFixed(1)}" r="1.4" fill="${P.brassDark}"/>`;
        }).join('')}
        <!-- Wide Concentric Clock-Dial Owl Eyes -->
        <circle cx="88" cy="114" r="23" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.5"/>
        <circle cx="136" cy="114" r="23" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.5"/>
        <circle cx="88" cy="114" r="15" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="1.8"/>
        <circle cx="136" cy="114" r="15" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="1.8"/>
        <circle cx="89" cy="114" r="8" fill="${P.ink}"/>
        <circle cx="137" cy="114" r="8" fill="${P.ink}"/>
        <circle cx="92" cy="111" r="2.8" fill="${P.cream}"/>
        <circle cx="140" cy="111" r="2.8" fill="${P.cream}"/>
        <!-- Sculpted Brass Diamond Beak -->
        <polygon points="103,122 121,122 112,144" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.3"/>
        <line x1="112" y1="122" x2="112" y2="142" stroke="${P.brassDark}" stroke-width="1.4"/>
      `,
      wing: `
        <!-- Left Semicircular Ivory & Brass 0..180° Protractor Wing -->
        ${protractorWingSvg(168, 118, -1, true)}
      `,
      limb: `
        <!-- Right Semicircular Ivory & Brass 0..180° Protractor Wing -->
        ${protractorWingSvg(22, 108, 1, true)}
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 12. UNIT-MITE — [1] Single Base-10 Cube (TEN-BLOCK)
  // --------------------------------------------------------------------------
  {
    id: 'unitmite',
    name: 'Unit-Mite',
    family: 'TEN-BLOCK',
    joints: { head: [112, 82], wing: [56, 134], limb: [144, 168], eyelet: [56, 134] },
    pivots: { head: [112, 150], wing: [164, 120], limb: [46, 28] },
    motion: { torso: 3, head: 9, wing: 14, limb: 14 },
    portraitPose: { tx: 220, ty: 152, scale: 0.88, shadowRx: 72, shadowRy: 11, shadowY: 232 },
    blueprintAnnotations: `
      <line x1="230" y1="48" x2="306" y2="48" stroke="${P.ink}" stroke-width="1.2" stroke-dasharray="3,2"/>
      <circle cx="230" cy="48" r="2.5" fill="${P.orange}"/>
      ${monoLabel(310, 48, 'MAGNETIC NODE', 9.5, P.orange)}
      ${monoLabel(18, 228, '[1] BASE-10 UNIT CUBE', 9.5, P.walnut)}
      ${monoLabel(294, 228, '10x -> RODTOWER-10', 9.5, P.cobalt)}
    `,
    svg: {
      torso: `
        <!-- Tactile Isometric 3D Stained-Beechwood [1] Base-10 Unit Cube -->
        ${isometricCubeSvg(56, 98, 86, 86, 24, 20, 'url(#grad-beech)', P.ochreLight, P.beechMid, { sw: 2.6, grain: true, innerBevel: true })}
        <!-- Carved recessed center panel with single brass unit stud (symmetrical!) -->
        <rect x="66" y="108" width="66" height="66" rx="5" fill="#F4E6B8" stroke="${P.beechDark}" stroke-width="2"/>
        <rect x="66" y="108" width="66" height="66" rx="5" fill="url(#wood-grain)"/>
        <!-- Giant crisp geometric single-unit column bar (reads as "1" facing BOTH left and right!) -->
        <rect x="92" y="118" width="14" height="46" rx="3" fill="${P.ink}"/>
        <rect x="95" y="121" width="4" height="40" rx="1.5" fill="#3E3B36"/>
        <!-- Turned wooden back peg foot grounded at y=212 -->
        <rect x="68" y="184" width="24" height="28" rx="8" fill="${P.beechDark}" stroke="${P.ink}" stroke-width="2.5"/>
      `,
      head: `
        <!-- Coiled brass antenna & glossy signal-orange magnetic sphere -->
        <line x1="112" y1="126" x2="112" y2="74" stroke="${P.ink}" stroke-width="3.2"/>
        <circle cx="112" cy="64" r="14" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.5"/>
        <circle cx="107" cy="59" r="4" fill="${P.orangeLight}"/>
        <!-- Sleek Bauhaus visor-eyes perched atop cube -->
        ${bakeliteTile3D(72, 112, 80, 36, 13, 5, 4, { inset: 3 })}
        <circle cx="95" cy="130" r="6.2" fill="${P.ink}"/>
        <circle cx="129" cy="130" r="6.2" fill="${P.ink}"/>
        <circle cx="97" cy="128" r="2.2" fill="${P.cream}"/>
        <circle cx="131" cy="128" r="2.2" fill="${P.cream}"/>
      `,
      wing: `
        <!-- Cute wooden magnetic dowel fin -->
        <polygon points="164,120 114,92 108,140 160,144" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="164,120 114,92 108,140 160,144" fill="url(#wood-grain)"/>
        ${rivetDot(132, 120, 4)}
      `,
      limb: `
        <!-- Bouncy carved beechwood front peg foot -->
        <rect x="34" y="18" width="26" height="46" rx="10" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.5"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 13. FIVEBAR — 5-Unit Mint Rod Caterpillar (TEN-BLOCK)
  // --------------------------------------------------------------------------
  {
    id: 'fivebar',
    name: 'Fivebar',
    family: 'TEN-BLOCK',
    joints: { head: [188, 134], wing: [22, 142], limb: [134, 174], eyelet: [26, 142] },
    pivots: { head: [38, 128], wing: [168, 124], limb: [48, 24] },
    motion: { torso: 3, head: 8, wing: 12, limb: 14 },
    portraitPose: { tx: 214, ty: 156, scale: 0.88, shadowRx: 108, shadowRy: 11, shadowY: 226 },
    blueprintAnnotations: `
      <line x1="128" y1="74" x2="268" y2="74" stroke="${P.mint}" stroke-width="1.5"/>
      <line x1="128" y1="68" x2="128" y2="80" stroke="${P.mint}" stroke-width="1.5"/>
      <line x1="268" y1="68" x2="268" y2="80" stroke="${P.mint}" stroke-width="1.5"/>
      ${monoLabel(198, 58, '5-UNIT MINT ROD (5+5=10)', 9.5, P.mintDark, 'middle')}
      ${monoLabel(20, 30, 'CUISENAIRE CATERPILLAR', 9.5, P.mintDark)}
    `,
    svg: {
      torso: `
        <!-- 5-Unit Isometric Stained-Mint Cuisenaire Rod Caterpillar (all 5 blocks clearly visible!) -->
        ${[0, 1, 2, 3, 4].map((i) => {
          const x = 18 + i * 33;
          const y = 122 + (i % 2 === 0 ? 0 : -6);
          const front = i % 2 === 0 ? P.mint : '#36A378';
          const side = P.mintDark;
          return `
            ${isometricCubeSvg(x, y, 31, 52, 8, 8, front, P.mintLight, side, { sw: 2.3, grain: true, innerBevel: true })}
            ${recessedPip(x + 15.5, y + 26, 4.6, P.cream)}
          `;
        }).join('')}
        <!-- Turned beechwood caterpillar peg feet -->
        <circle cx="44" cy="186" r="10" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.4"/>
        <circle cx="84" cy="186" r="10" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.4"/>
        <circle cx="164" cy="186" r="10" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2.4"/>
      `,
      head: `
        <!-- Joyful 3D Mint Wood Caterpillar Head Cap & Brass Antennae -->
        <line x1="54" y1="92" x2="44" y2="54" stroke="${P.ink}" stroke-width="2.8"/>
        <line x1="78" y1="92" x2="94" y2="54" stroke="${P.ink}" stroke-width="2.8"/>
        <circle cx="44" cy="52" r="7" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.2"/>
        <circle cx="94" cy="52" r="7" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.2"/>
        ${bakeliteTile3D(28, 92, 66, 66, 13, 6, 5, { faceFill: P.mint, sideFill: P.mintDark, inset: 4 })}
        <circle cx="52" cy="120" r="6" fill="${P.ink}"/>
        <circle cx="76" cy="120" r="6" fill="${P.ink}"/>
        <circle cx="54" cy="118" r="2.2" fill="${P.cream}"/>
        <circle cx="78" cy="118" r="2.2" fill="${P.cream}"/>
        ${rivetDot(42, 134, 3)}
        ${rivetDot(84, 134, 3)}
        <path d="M 52 138 Q 64 148 76 138" fill="none" stroke="${P.ink}" stroke-width="2.6"/>
      `,
      wing: `
        <!-- Golden wooden magnetic tail-peg cap -->
        <polygon points="168,124 118,98 112,142 164,146" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="168,124 118,98 112,142 164,146" fill="url(#wood-grain)"/>
        ${rivetDot(136, 122, 4)}
      `,
      limb: `
        <!-- Animated wooden front caterpillar foot -->
        <rect x="36" y="14" width="26" height="34" rx="11" fill="url(#grad-gold)" stroke="${P.ink}" stroke-width="2.5"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 14. NINEBRIDGE — 9-Unit Arch Hound (TEN-BLOCK)
  // --------------------------------------------------------------------------
  {
    id: 'ninebridge',
    name: 'Ninebridge',
    family: 'TEN-BLOCK',
    joints: { head: [166, 108], wing: [44, 128], limb: [152, 168], eyelet: [44, 128] },
    pivots: { head: [42, 134], wing: [168, 126], limb: [46, 26] },
    motion: { torso: 2, head: 6, wing: 12, limb: 10 },
    portraitPose: { tx: 218, ty: 150, scale: 0.90, shadowRx: 94, shadowRy: 11, shadowY: 228 },
    blueprintAnnotations: `
      <line x1="220" y1="94" x2="288" y2="44" stroke="${P.cobalt}" stroke-width="1.3" stroke-dasharray="3,2"/>
      <circle cx="220" cy="94" r="2.5" fill="${P.cobalt}"/>
      ${monoLabel(292, 44, '[+1?] MISSING 10TH', 9.5, P.cobalt)}
      ${monoLabel(20, 30, '9-CUBE ARCH HOUND · 9+1=10', 9.5, P.scarlet)}
    `,
    svg: {
      torso: `
        <!-- 9-Unit 3D Isometric Scarlet & Beechwood Arch Hound (9 countable wood cubes!) -->
        ${[
          { x: 44, y: 174, f: 'url(#grad-beech)', t: P.beechLight, s: P.beechMid },
          { x: 44, y: 140, f: P.scarlet, t: P.scarletLight, s: P.scarletDark },
          { x: 44, y: 106, f: 'url(#grad-beech)', t: P.beechLight, s: P.beechMid },
          { x: 78, y: 94, f: P.scarlet, t: P.scarletLight, s: P.scarletDark },
          { x: 112, y: 94, f: P.scarletLight, t: P.orangeLight, s: P.scarlet },
          { x: 146, y: 106, f: 'url(#grad-beech)', t: P.beechLight, s: P.beechMid },
          { x: 146, y: 140, f: P.scarlet, t: P.scarletLight, s: P.scarletDark },
          { x: 78, y: 128, f: P.ochre, t: P.ochreBright, s: P.ochreDark },
          { x: 112, y: 128, f: P.beechMid, t: P.beech, s: P.beechDark },
        ].map((b) => `
          ${isometricCubeSvg(b.x, b.y, 32, 32, 7, 6, b.f, b.t, b.s, { sw: 2.3, grain: true })}
          ${rivetDot(b.x + 16, b.y + 16, 3.3)}
        `).join('')}
        <!-- Missing 10th Cube Ghost Socket atop arch (symmetrical "+" emblem!) -->
        <rect x="95" y="50" width="34" height="34" rx="4" fill="${P.cream}" fill-opacity="0.72" stroke="${P.cobalt}" stroke-width="2.4" stroke-dasharray="5,3"/>
        <line x1="112" y1="60" x2="112" y2="74" stroke="${P.cobalt}" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="105" y1="67" x2="119" y2="67" stroke="${P.cobalt}" stroke-width="2.6" stroke-linecap="round"/>
      `,
      head: `
        <!-- 3D Beveled Beechwood & Scarlet Arch-Hound Head -->
        ${bakeliteTile3D(34, 88, 92, 66, 9, 7, 5, { faceFill: P.scarlet, sideFill: P.scarletDark, inset: 4 })}
        <rect x="42" y="96" width="76" height="50" rx="5" fill="url(#grad-beech)" stroke="${P.ink}" stroke-width="2"/>
        <rect x="42" y="96" width="76" height="50" rx="5" fill="url(#wood-grain)"/>
        <!-- Floppy block-wood ear -->
        ${bakeliteTile3D(34, 64, 28, 44, 6, 4, 4, { faceFill: P.scarletDark, sideFill: '#6E1E0F', inset: 2.5 })}
        <!-- Eye & glossy block nose -->
        <circle cx="94" cy="118" r="6" fill="${P.ink}"/>
        <circle cx="96" cy="116" r="2.1" fill="${P.cream}"/>
        <rect x="120" y="112" width="22" height="22" rx="5" fill="${P.ink}"/>
        <rect x="124" y="115" width="7" height="4" rx="1.5" fill="${P.cream}" fill-opacity="0.45"/>
        <line x1="86" y1="138" x2="112" y2="138" stroke="${P.ink}" stroke-width="2.5"/>
      `,
      wing: `
        <!-- Wagging scarlet wooden block tail -->
        <polygon points="168,126 118,86 104,118 158,144" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="168,126 118,86 104,118 158,144" fill="url(#wood-grain)"/>
        ${rivetDot(136, 118, 3.5)}
      `,
      limb: `
        <!-- Front arch pillar paw -->
        ${bakeliteTile3D(32, 16, 30, 42, 5, 5, 4, { faceFill: 'url(#grad-beech)', sideFill: P.beechMid, inset: 2.5 })}
        <rect x="32" y="46" width="36" height="12" rx="3" fill="${P.ink}"/>
      `,
    },
  },

  // --------------------------------------------------------------------------
  // 15. RODTOWER-10 — 10-Unit Modular Ten-Rod (TEN-BLOCK — Reference Board Match!)
  // --------------------------------------------------------------------------
  {
    id: 'rodtower10',
    name: 'Rodtower-10',
    family: 'TEN-BLOCK',
    joints: { head: [112, 32], wing: [82, 114], limb: [148, 114], eyelet: [148, 114] },
    pivots: { head: [112, 166], wing: [158, 116], limb: [28, 86] },
    motion: { torso: 1.5, head: 5, wing: 8, limb: 9 },
    portraitPose: { tx: 214, ty: 158, scale: 0.86, shadowRx: 58, shadowRy: 10, shadowY: 238 },
    blueprintAnnotations: `
      <!-- Exact vertical dimension bracket matching 01_creature_taxonomy.jpg! -->
      <path d="M 290 82 L 304 82 L 304 232 L 290 232" fill="none" stroke="${P.ink}" stroke-width="1.6"/>
      <line x1="304" y1="156" x2="318" y2="156" stroke="${P.ink}" stroke-width="1.4"/>
      ${monoLabel(324, 144, '10-UNIT', 10, P.ink)}
      ${monoLabel(324, 158, 'MODULAR', 10, P.ink)}
      ${monoLabel(324, 172, 'TOWER', 10, P.cobalt)}
      ${monoLabel(22, 228, '10 × [1] = 1 TEN-ROD', 9.5, P.walnut)}
    `,
    svg: {
      torso: `
        <!-- Iconic Isometric 3D-Shaded Modular 1..10 Bauhaus Rainbow Stack (01_creature_taxonomy.jpg!) -->
        ${[
          { n: 1, f: P.scarlet, t: P.scarletLight, s: P.scarletDark },
          { n: 2, f: P.orange, t: P.orangeLight, s: P.orangeDark },
          { n: 3, f: P.yellow, t: '#FCE07A', s: P.yellowDark },
          { n: 4, f: P.mint, t: P.mintLight, s: P.mintDark },
          { n: 5, f: P.cobalt, t: P.cobaltLight, s: P.cobaltDark },
          { n: 6, f: P.indigo, t: '#7E6CE0', s: P.indigoDark },
          { n: 7, f: P.magenta, t: '#EB6AA9', s: P.magentaDark },
          { n: 8, f: P.walnut, t: P.beechDark, s: '#4E3219' },
          { n: 9, f: P.ochre, t: P.ochreLight, s: P.ochreDark },
          { n: 10, f: P.teal, t: '#3CB2B2', s: P.tealDark },
        ]
          .reverse() // Draw bottom-to-top so top isometric faces overlap naturally in 3D!
          .map((seg) => {
            const i = seg.n - 1;
            const y = 30 + i * 17.6;
            const darkText = seg.n === 3 || seg.n === 9;
            return `
              ${isometricCubeSvg(86, y, 48, 17.6, 15, 7, seg.f, seg.t, seg.s, { sw: 2.2 })}
              ${techText(110, y + 9, String(seg.n), 12.5, darkText ? P.ink : P.cream)}
            `;
          })
          .join('')}
        <!-- Grounded dark slate base plinth -->
        <rect x="78" y="206" width="76" height="7" rx="2.5" fill="${P.ink}"/>
      `,
      head: `
        <!-- Sleek Golden-Brass & Beechwood Sentinel Crown perched atop Cube 1 -->
        ${bakeliteTile3D(80, 114, 60, 48, 8, 7, 5, { faceFill: 'url(#grad-gold)', sideFill: P.ochreDark, inset: 3 })}
        <polygon points="86,114 98,88 110,108 122,88 134,114" fill="${P.ochreBright}" stroke="${P.ink}" stroke-width="2.4" stroke-linejoin="round"/>
        <rect x="89" y="125" width="42" height="22" rx="5" fill="${P.ink}"/>
        <circle cx="101" cy="136" r="4.5" fill="${P.ochreBright}"/>
        <circle cx="120" cy="136" r="4.5" fill="${P.ochreBright}"/>
      `,
      wing: `
        <!-- Left Brass Caliper Measurement Rail -->
        <path d="M 158 58 L 128 58 L 128 174 L 158 174" fill="none" stroke="${P.brass}" stroke-width="7" stroke-linejoin="round"/>
        <path d="M 158 58 L 128 58 L 128 174 L 158 174" fill="none" stroke="${P.ink}" stroke-width="2.4" stroke-linejoin="round"/>
        ${[0, 1, 2, 3, 4].map((i) => `<line x1="128" y1="${74 + i * 21}" x2="138" y2="${74 + i * 21}" stroke="${P.ink}" stroke-width="1.8"/>`).join('')}
        ${rivetDot(128, 116, 4.5)}
      `,
      limb: `
        <!-- Right Modular Magnetic Cube-Arm -->
        ${isometricCubeSvg(26, 66, 36, 36, 9, 6, 'url(#grad-gold)', P.ochreBright, P.ochreDark, { sw: 2.4 })}
        ${isometricCubeSvg(32, 106, 28, 28, 8, 5, P.orange, P.orangeLight, P.orangeDark, { sw: 2.3 })}
        ${rivetDot(44, 84, 3.6)}
      `,
    },
  },
];

// ============================================================================
// BUILD 512x512 CUTOUT SHEET SVG + MANIFEST
// ============================================================================

function buildFiguraBundle(spec) {
  const neck = torsoJoint(spec.joints.head[0], spec.joints.head[1]);
  const wing = torsoJoint(spec.joints.wing[0], spec.joints.wing[1]);
  const limb = torsoJoint(spec.joints.limb[0], spec.joints.limb[1]);
  const eyelet = torsoJoint(spec.joints.eyelet[0], spec.joints.eyelet[1]);

  const parts = [
    {
      id: 'wing_flap',
      ...SLOTS.wing_flap,
      pivotX: spec.pivots.wing[0],
      pivotY: spec.pivots.wing[1],
      attachX: wing.attachX,
      attachY: wing.attachY,
      zIndex: spec.zOrder?.wing_flap ?? 1,
      swingDeg: spec.motion?.wing ?? 9,
      phaseOffset: 0.4,
    },
    {
      id: 'base_torso',
      ...SLOTS.base_torso,
      pivotX: TORSO_PIVOT_X,
      pivotY: TORSO_PIVOT_Y,
      attachX: TORSO_ATTACH_X,
      attachY: TORSO_ATTACH_Y,
      zIndex: spec.zOrder?.base_torso ?? 2,
      swingDeg: spec.motion?.torso ?? 2,
      phaseOffset: 0,
    },
    {
      id: 'fore_limb',
      ...SLOTS.fore_limb,
      pivotX: spec.pivots.limb[0],
      pivotY: spec.pivots.limb[1],
      attachX: limb.attachX,
      attachY: limb.attachY,
      zIndex: spec.zOrder?.fore_limb ?? 3,
      swingDeg: spec.motion?.limb ?? 11,
      phaseOffset: 1.55,
    },
    {
      id: 'head_dial',
      ...SLOTS.head_dial,
      pivotX: spec.pivots.head[0],
      pivotY: spec.pivots.head[1],
      attachX: neck.attachX,
      attachY: neck.attachY,
      zIndex: spec.zOrder?.head_dial ?? 4,
      swingDeg: spec.motion?.head ?? 6,
      phaseOffset: 0.9,
    },
    {
      id: 'brass_eyelet',
      ...SLOTS.brass_eyelet,
      pivotX: 24,
      pivotY: 24,
      attachX: eyelet.attachX,
      attachY: eyelet.attachY,
      zIndex: 5,
      swingDeg: 0,
      phaseOffset: 0,
    },
  ];

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <clipPath id="clip-torso"><rect x="0" y="0" width="${SLOTS.base_torso.sw}" height="${SLOTS.base_torso.sh}"/></clipPath>
    <clipPath id="clip-head"><rect x="0" y="0" width="${SLOTS.head_dial.sw}" height="${SLOTS.head_dial.sh}"/></clipPath>
    <clipPath id="clip-wing"><rect x="0" y="0" width="${SLOTS.wing_flap.sw}" height="${SLOTS.wing_flap.sh}"/></clipPath>
    <clipPath id="clip-limb"><rect x="0" y="0" width="${SLOTS.fore_limb.sw}" height="${SLOTS.fore_limb.sh}"/></clipPath>
    <clipPath id="clip-eyelet"><rect x="0" y="0" width="${SLOTS.brass_eyelet.sw}" height="${SLOTS.brass_eyelet.sh}"/></clipPath>
    ${sharedSvgDefs()}
  </defs>
  <g id="base_torso" transform="translate(${SLOTS.base_torso.sx}, ${SLOTS.base_torso.sy})" clip-path="url(#clip-torso)" stroke-linejoin="round" stroke-linecap="round">
    ${spec.svg.torso}
  </g>
  <g id="head_dial" transform="translate(${SLOTS.head_dial.sx}, ${SLOTS.head_dial.sy})" clip-path="url(#clip-head)" stroke-linejoin="round" stroke-linecap="round">
    ${spec.svg.head}
  </g>
  <g id="wing_flap" transform="translate(${SLOTS.wing_flap.sx}, ${SLOTS.wing_flap.sy})" clip-path="url(#clip-wing)" stroke-linejoin="round" stroke-linecap="round">
    ${spec.svg.wing}
  </g>
  <g id="fore_limb" transform="translate(${SLOTS.fore_limb.sx}, ${SLOTS.fore_limb.sy})" clip-path="url(#clip-limb)" stroke-linejoin="round" stroke-linecap="round">
    ${spec.svg.limb}
  </g>
  <g id="brass_eyelet" transform="translate(${SLOTS.brass_eyelet.sx}, ${SLOTS.brass_eyelet.sy})" clip-path="url(#clip-eyelet)" stroke-linejoin="round" stroke-linecap="round">
    ${brassEyeletSvg()}
  </g>
</svg>`;

  const manifest = {
    id: spec.id,
    name: spec.name,
    family: spec.family,
    sheetUrl: `./assets/figuras/${spec.id}.webp`,
    sheetWidth: 512,
    sheetHeight: 512,
    logicalWidth: LOGICAL_W,
    logicalHeight: LOGICAL_H,
    groundY: GROUND_Y,
    parts,
  };

  return { svg, manifest };
}

/**
 * Assemble a Figura's 5 parts in exact rig z-order around torso center (112, 112),
 * verifying zero-gap joints and reusing identical high-craft art in portraits & cover!
 */
function assembleFiguraGroup(spec, { tx, ty, scale = 1 }) {
  const ordered = [
    {
      id: 'wing_flap',
      z: spec.zOrder?.wing_flap ?? 1,
      gx: spec.joints.wing[0] - 112,
      gy: spec.joints.wing[1] - 112,
      px: spec.pivots.wing[0],
      py: spec.pivots.wing[1],
      markup: spec.svg.wing,
    },
    {
      id: 'base_torso',
      z: spec.zOrder?.base_torso ?? 2,
      gx: 0,
      gy: 0,
      px: 112,
      py: 112,
      markup: spec.svg.torso,
    },
    {
      id: 'fore_limb',
      z: spec.zOrder?.fore_limb ?? 3,
      gx: spec.joints.limb[0] - 112,
      gy: spec.joints.limb[1] - 112,
      px: spec.pivots.limb[0],
      py: spec.pivots.limb[1],
      markup: spec.svg.limb,
    },
    {
      id: 'head_dial',
      z: spec.zOrder?.head_dial ?? 4,
      gx: spec.joints.head[0] - 112,
      gy: spec.joints.head[1] - 112,
      px: spec.pivots.head[0],
      py: spec.pivots.head[1],
      markup: spec.svg.head,
    },
    {
      id: 'brass_eyelet',
      z: 5,
      gx: spec.joints.eyelet[0] - 112,
      gy: spec.joints.eyelet[1] - 112,
      px: 24,
      py: 24,
      markup: brassEyeletSvg(),
    },
  ].sort((a, b) => a.z - b.z);

  const layers = ordered
    .map(
      (p) => `
      <g transform="translate(${(p.gx - p.px).toFixed(1)}, ${(p.gy - p.py).toFixed(1)})">
        ${p.markup}
      </g>`
    )
    .join('');

  return `
    <g transform="translate(${tx}, ${ty}) scale(${scale})" stroke-linejoin="round" stroke-linecap="round">
      ${layers}
    </g>
  `;
}

// ============================================================================
// 440x260 ASSEMBLED ARCHIVAL BLUEPRINT PORTRAITS (public/assets/portraits/<id>.webp)
// ============================================================================

function buildPortraitSvg(spec) {
  const pose = spec.portraitPose || { tx: 220, ty: 148, scale: 0.9, shadowRx: 84, shadowRy: 11, shadowY: 228 };
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="440" height="260" viewBox="0 0 440 260">
  <defs>
    ${sharedSvgDefs()}
    <pattern id="bp-grid-minor" width="16" height="16" patternUnits="userSpaceOnUse">
      <path d="M 16 0 L 0 0 0 16" fill="none" stroke="#B7CDD8" stroke-opacity="0.58" stroke-width="0.9"/>
    </pattern>
    <pattern id="bp-grid-major" width="64" height="64" patternUnits="userSpaceOnUse">
      <path d="M 64 0 L 0 0 0 64" fill="none" stroke="#97B5C4" stroke-opacity="0.55" stroke-width="1.2"/>
    </pattern>
  </defs>

  <!-- Archival #FAF7F0 cyan-gray quad-grid drafting card (matching 04_figura_folio.jpg!) -->
  <rect x="0" y="0" width="440" height="260" fill="${P.ivory}"/>
  <rect x="8" y="8" width="424" height="244" rx="6" fill="url(#bp-grid-minor)"/>
  <rect x="8" y="8" width="424" height="244" rx="6" fill="url(#bp-grid-major)"/>
  <!-- Subtle archival card inner hairline border & corner registration crosshairs -->
  <rect x="8" y="8" width="424" height="244" rx="6" fill="none" stroke="#CFC7B6" stroke-width="1.4"/>
  <path d="M 16 24 L 16 16 L 24 16 M 416 16 L 424 16 L 424 24 M 16 236 L 16 244 L 24 244 M 416 244 L 424 244 L 424 236"
        fill="none" stroke="#8FA8B5" stroke-width="1.3"/>

  <!-- Subtle grounded contact drop-shadow under assembled Figura -->
  <ellipse cx="${pose.tx}" cy="${pose.shadowY}" rx="${pose.shadowRx}" ry="${pose.shadowRy}" fill="#9FB0B8" fill-opacity="0.45"/>
  <ellipse cx="${pose.tx}" cy="${pose.shadowY}" rx="${(pose.shadowRx * 0.68).toFixed(1)}" ry="${(pose.shadowRy * 0.58).toFixed(1)}" fill="${P.ink}" fill-opacity="0.14"/>

  <!-- Fully Assembled Heroic Figura -->
  ${assembleFiguraGroup(spec, { tx: pose.tx, ty: pose.ty, scale: pose.scale })}

  <!-- Authentic Blueprint Drafting Annotations -->
  <g stroke-linecap="round" stroke-linejoin="round">
    ${spec.blueprintAnnotations || ''}
  </g>
</svg>`;
}

// ============================================================================
// 480x720 BAUHAUS POP-UP COVER CARD (cover_2x3.webp)
// ============================================================================

function buildCoverSvg() {
  const tapelash = FIGURA_SPECS.find((s) => s.id === 'tapelash');
  const clackstack = FIGURA_SPECS.find((s) => s.id === 'clackstack');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720" viewBox="0 0 480 720">
  <defs>
    ${sharedSvgDefs()}
    <pattern id="mat-grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#FAF7F0" stroke-opacity="0.14" stroke-width="1"/>
    </pattern>
    <pattern id="dot-grid" width="16" height="16" patternUnits="userSpaceOnUse">
      <circle cx="8" cy="8" r="1" fill="#1B4D3E" fill-opacity="0.18"/>
    </pattern>
  </defs>

  <!-- Viridian Cutting Mat Backdrop -->
  <rect x="0" y="0" width="480" height="720" fill="${P.forest}"/>
  <rect x="0" y="0" width="480" height="720" fill="url(#mat-grid)"/>

  <!-- Ruler Edge Ticks on Viridian Mat -->
  ${Array.from({ length: 19 }, (_, i) => {
    const x = 24 + i * 24;
    return `<line x1="${x}" y1="0" x2="${x}" y2="${i % 2 === 0 ? 12 : 7}" stroke="${P.ivory}" stroke-opacity="0.55" stroke-width="1.5"/>`;
  }).join('')}
  ${Array.from({ length: 29 }, (_, i) => {
    const y = 24 + i * 24;
    return `<line x1="0" y1="${y}" x2="${i % 2 === 0 ? 12 : 7}" y2="${y}" stroke="${P.ivory}" stroke-opacity="0.55" stroke-width="1.5"/>`;
  }).join('')}

  <!-- Archival Cream Pop-Up Folio Plaque -->
  <rect x="26" y="28" width="428" height="664" rx="14" fill="${P.ivory}" stroke="${P.ink}" stroke-width="3.5"/>
  <rect x="34" y="36" width="412" height="648" rx="10" fill="url(#dot-grid)" stroke="${P.ink}" stroke-width="1.5"/>

  <!-- 4 Refined Brass Corner Eyelets -->
  ${[[46, 48], [434, 48], [46, 672], [434, 672]].map(([cx, cy]) => `
    <circle cx="${cx}" cy="${cy}" r="7.5" fill="url(#grad-brass)" stroke="${P.ink}" stroke-width="2"/>
    <circle cx="${cx}" cy="${cy}" r="2.8" fill="${P.brassDark}" stroke="${P.ink}" stroke-width="1"/>
  `).join('')}

  <!-- Signal Orange Bauhaus Header Banner -->
  <rect x="44" y="64" width="392" height="104" rx="8" fill="${P.orange}" stroke="${P.ink}" stroke-width="3"/>
  <text x="240" y="114" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" font-size="60" letter-spacing="4" fill="${P.cream}" text-anchor="middle">TENFOLD</text>
  <rect x="52" y="130" width="376" height="26" rx="4" fill="${P.ink}"/>
  <text x="240" y="143" dy="0.35em" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="11.5" letter-spacing="1.6" fill="${P.ivory}" text-anchor="middle">THE POP-UP MATH CONSTRUCT ADVENTURE</text>

  <!-- Bauhaus Spec Tag Strip -->
  <rect x="44" y="180" width="392" height="28" rx="4" fill="${P.puttyLight}" stroke="${P.ink}" stroke-width="2"/>
  <text x="240" y="198" font-family="Courier New, monospace" font-weight="700" font-size="12" fill="${P.ink}" text-anchor="middle">OP-TEN // FOLD ENGINE · 5 TOY FAMILIES · K-3 MATH</text>

  <!-- Unfolded Corrugated Cardboard Diorama Stage -->
  <polygon points="44,492 84,398 396,398 436,492" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="3"/>
  <polygon points="44,492 84,398 396,398 436,492" fill="url(#wood-grain)"/>
  <polygon points="44,492 436,492 436,512 44,512" fill="${P.beechDark}" stroke="${P.ink}" stroke-width="3"/>
  <!-- Cardboard Grid Squares -->
  <line x1="240" y1="398" x2="240" y2="492" stroke="${P.ink}" stroke-width="2.5"/>
  <line x1="142" y1="398" x2="122" y2="492" stroke="${P.ink}" stroke-opacity="0.45" stroke-width="1.8"/>
  <line x1="338" y1="398" x2="358" y2="492" stroke="${P.ink}" stroke-opacity="0.45" stroke-width="1.8"/>
  <line x1="64" y1="444" x2="416" y2="444" stroke="${P.ink}" stroke-opacity="0.45" stroke-width="1.8"/>

  <!-- Tile Number Callouts [2] and [7] placed cleanly in foreground -->
  <rect x="128" y="458" width="34" height="26" rx="4" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.2"/>
  ${techText(145, 471, '2', 17, P.ink)}
  <rect x="318" y="458" width="34" height="26" rx="4" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.2"/>
  ${techText(335, 471, '7', 17, P.ink)}

  <!-- Grounded shadows under hero & rival -->
  <ellipse cx="148" cy="456" rx="68" ry="10" fill="${P.ink}" fill-opacity="0.22"/>
  <ellipse cx="340" cy="452" rx="58" ry="10" fill="${P.ink}" fill-opacity="0.22"/>

  <!-- Cobalt Blueprint Measurement Arc: 7 - 2 = GAP 5! -->
  <path d="M 136 334 Q 240 232 344 314" fill="none" stroke="${P.cobalt}" stroke-width="4.5" stroke-dasharray="9,5"/>
  <polygon points="348,318 332,302 328,322" fill="${P.cobalt}"/>
  <rect x="148" y="242" width="184" height="36" rx="18" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.8"/>
  ${techText(240, 260, '7 - 2 = GAP 5!', 17, P.cream)}

  <!-- LEFT HERO: Upgraded High-Craft Tapelash (framed cleanly inside plaque!) -->
  ${assembleFiguraGroup(tapelash, { tx: 154, ty: 396, scale: 0.56 })}

  <!-- RIGHT RIVAL: Upgraded High-Craft Clackstack -->
  ${assembleFiguraGroup(clackstack, { tx: 342, ty: 386, scale: 0.63 })}

  <!-- Mini OP-TEN Console Dock & Proportional Snap-Blocks [3] [2] [5] -->
  <rect x="44" y="534" width="392" height="122" rx="10" fill="${P.puttyLight}" stroke="${P.ink}" stroke-width="3"/>
  <rect x="58" y="548" width="364" height="44" rx="6" fill="#2B2E34" stroke="${P.ink}" stroke-width="2.4"/>

  <!-- Proportional Snap-Blocks [3] + [2] = [5] -->
  <rect x="68" y="555" width="72" height="30" rx="5" fill="${P.mintLight}" stroke="${P.ink}" stroke-width="2.4"/>
  ${techText(104, 570, '3', 18, P.ink)}
  ${techText(152, 570, '+', 20, P.cream)}
  <rect x="164" y="555" width="48" height="30" rx="5" fill="#E87D4B" stroke="${P.ink}" stroke-width="2.4"/>
  ${techText(188, 570, '2', 18, P.ink)}
  ${techText(224, 570, '=', 20, P.cream)}
  <rect x="236" y="555" width="120" height="30" rx="5" fill="#F2C94C" stroke="${P.ink}" stroke-width="2.4"/>
  ${techText(296, 570, '5 · BULLSEYE!', 15, P.ink)}

  <!-- Bottom OP-TEN Tactile Keycaps -->
  <rect x="58" y="604" width="74" height="38" rx="6" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
  ${techText(95, 623, '+ SNAP', 12, P.ink)}
  <rect x="142" y="604" width="74" height="38" rx="6" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
  ${techText(179, 623, '- SLICE', 12, P.ink)}
  <rect x="226" y="604" width="74" height="38" rx="6" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
  ${techText(263, 623, 'S SPLIT', 12, P.ink)}
  <rect x="310" y="604" width="112" height="38" rx="6" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.6"/>
  ${techText(366, 623, 'ENTER · FIRE', 12, P.cream)}
</svg>`;
}

// ============================================================================
// ACOUSTIC TOY-BOX & OP-1 POCKET-SYNTH WAV SYNTHESIS + FFMPEG OPUS ENCODING
// (Skipped when audio files already exist unless --rebuild-audio is passed)
// ============================================================================

const SAMPLE_RATE = 48000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function encodeWav(samples, channels = 1, sampleRate = SAMPLE_RATE) {
  const numFrames = Math.floor(samples.length / channels);
  const dataBytes = numFrames * channels * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), offset);
    offset += 2;
  }
  return buf;
}

function normalizePeak(arr, targetPeak = 0.88) {
  let max = 0;
  for (let i = 0; i < arr.length; i++) {
    const a = Math.abs(arr[i]);
    if (a > max) max = a;
  }
  if (max < 1e-6) return arr;
  const gain = targetPeak / max;
  for (let i = 0; i < arr.length; i++) arr[i] *= gain;
  return arr;
}

function biquadBandpass(input, freq, q) {
  const out = new Float32Array(input.length);
  const w0 = (2 * Math.PI * freq) / SAMPLE_RATE;
  const alpha = Math.sin(w0) / (2 * q);
  const cosw = Math.cos(w0);
  const b0 = alpha;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * cosw;
  const a2 = 1 - alpha;

  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = (b0 * x0 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    out[i] = y0;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = y0;
  }
  return out;
}

function synthesizeSfxMap() {
  const sfx = {};
  {
    const dur = 0.26, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(101), raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      raw[i] = (rand() * 2 - 1) * (Math.exp(-t * 14) * Math.min(1, t * 400) * 0.5 + (t >= 0.065 ? Math.exp(-(t - 0.065) * 65) * 1.1 : 0));
    }
    const mid = biquadBandpass(raw, 1850, 1.3), hi = biquadBandpass(raw, 4400, 1.8), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      out[i] = mid[i] * 0.8 + hi[i] * 0.6 + (t >= 0.065 ? Math.sin(2 * Math.PI * 240 * (t - 0.065)) * Math.exp(-(t - 0.065) * 55) * 0.35 : 0);
    }
    sfx.cardstock_fold = normalizePeak(out, 0.86);
  }
  {
    const dur = 0.16, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(202), raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      raw[i] = (rand() * 2 - 1) * Math.sin(Math.min(1, t / dur) * Math.PI) * Math.exp(-t * 10);
    }
    const bp = biquadBandpass(raw, 2600, 1.6), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      out[i] = bp[i] * 1.2 + Math.sin(2 * Math.PI * (520 + t * 1400) * t) * Math.exp(-t * 45) * 0.28;
    }
    sfx.paper_flip = normalizePeak(out, 0.84);
  }
  {
    const dur = 0.15, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(303), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      out[i] = Math.sin(2 * Math.PI * 840 * t) * Math.exp(-t * 48) + Math.sin(2 * Math.PI * 1960 * t) * Math.exp(-t * 78) * 0.55 + Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 42) * 0.5 + (rand() * 2 - 1) * Math.exp(-t * 240) * 0.4;
    }
    sfx.block_snap = normalizePeak(out, 0.88);
  }
  {
    const dur = 0.2, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(404), out = new Float32Array(n);
    const addClack = (startT, amp, pitchScale) => {
      const s = Math.floor(startT * SAMPLE_RATE);
      for (let i = s; i < n; i++) {
        const dt = (i - s) / SAMPLE_RATE;
        out[i] += (Math.sin(2 * Math.PI * 2480 * pitchScale * dt) * Math.exp(-dt * 72) + Math.sin(2 * Math.PI * 3920 * pitchScale * dt) * Math.exp(-dt * 95) * 0.65 + Math.sin(2 * Math.PI * 5850 * pitchScale * dt) * Math.exp(-dt * 120) * 0.35 + (rand() * 2 - 1) * Math.exp(-dt * 280) * 0.35) * amp;
      }
    };
    addClack(0.0, 1.0, 1.0);
    addClack(0.048, 0.72, 1.08);
    sfx.domino_clack = normalizePeak(out, 0.88);
  }
  {
    const dur = 0.11, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(505), raw = new Float32Array(n);
    for (let i = 0; i < n; i++) raw[i] = (rand() * 2 - 1) * Math.exp(-(i / SAMPLE_RATE) * 140);
    const plastic = biquadBandpass(raw, 3100, 2.2), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      out[i] = plastic[i] * 1.1 + Math.sin(2 * Math.PI * 680 * t) * Math.exp(-t * 90) * 0.45 + (t > 0.022 ? Math.sin(2 * Math.PI * 1420 * (t - 0.022)) * Math.exp(-(t - 0.022) * 110) * 0.55 : 0);
    }
    sfx.split_flap_tick = normalizePeak(out, 0.85);
  }
  {
    const dur = 0.34, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(606), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const phase = t < 0.25 ? t * (55 + t * 240) : 0;
      const tooth = t < 0.25 ? Math.pow(Math.max(0, Math.sin(2 * Math.PI * phase)), 8) : 0;
      const steel = (rand() * 2 - 1) * (0.18 + tooth * 0.85) * (t < 0.25 ? 1 : 0);
      let clink = 0;
      if (t >= 0.25) {
        const dt = t - 0.25;
        clink = (Math.sin(2 * Math.PI * 3420 * dt) * 0.6 + Math.sin(2 * Math.PI * 5180 * dt) * 0.45 + Math.sin(2 * Math.PI * 1240 * dt) * 0.35) * Math.exp(-dt * 42);
      }
      out[i] = steel * 0.75 + clink;
    }
    const shaped = biquadBandpass(out, 3600, 0.9);
    for (let i = 0; i < n; i++) out[i] = out[i] * 0.55 + shaped[i] * 0.7;
    sfx.tape_zip = normalizePeak(out, 0.86);
  }
  {
    const dur = 0.52, n = Math.floor(SAMPLE_RATE * dur), out = new Float32Array(n);
    for (const note of [{ f: 523.25, t0: 0.0, amp: 0.7 }, { f: 659.25, t0: 0.045, amp: 0.75 }, { f: 783.99, t0: 0.09, amp: 0.8 }, { f: 1046.5, t0: 0.135, amp: 0.9 }]) {
      const s = Math.floor(note.t0 * SAMPLE_RATE);
      for (let i = s; i < n; i++) {
        const dt = (i - s) / SAMPLE_RATE;
        out[i] += (Math.sin(2 * Math.PI * note.f * dt) + Math.sin(2 * Math.PI * note.f * 4 * dt) * Math.exp(-dt * 28) * 0.22) * Math.min(1, dt * 320) * Math.exp(-dt * 7.8) * note.amp;
      }
    }
    sfx.bullseye_chime = normalizePeak(out, 0.86);
  }
  {
    const dur = 0.58, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(808), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      let v = Math.sin(2 * Math.PI * (145 - Math.min(t, 0.06) * 800) * t) * Math.exp(-t * 32) * 0.95 + (rand() * 2 - 1) * Math.exp(-t * 140) * 0.45;
      if (t >= 0.075) { const dt = t - 0.075; v += (Math.sin(2 * Math.PI * 1046.5 * dt) + 0.35 * Math.sin(2 * Math.PI * 2093 * dt)) * Math.exp(-dt * 6.5) * 0.65; }
      if (t >= 0.15) { const dt = t - 0.15; v += Math.sin(2 * Math.PI * 1567.98 * dt) * Math.exp(-dt * 7.2) * 0.6; }
      out[i] = v;
    }
    sfx.exact_zero_stamp = normalizePeak(out, 0.88);
  }
  {
    const dur = 0.46, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(909), out = new Float32Array(n);
    for (const ct of [0.0, 0.075, 0.15, 0.225]) {
      const s = Math.floor(ct * SAMPLE_RATE);
      for (let i = s; i < Math.min(n, s + 2400); i++) {
        const dt = (i - s) / SAMPLE_RATE;
        out[i] += (Math.sin(2 * Math.PI * 1680 * dt) * 0.6 + (rand() * 2 - 1) * 0.4) * Math.exp(-dt * 110);
      }
    }
    for (const [bt, amp] of [[0.30, 0.9], [0.38, 0.45]]) {
      const s = Math.floor(bt * SAMPLE_RATE);
      for (let i = s; i < n; i++) {
        const dt = (i - s) / SAMPLE_RATE;
        out[i] += (Math.sin(2 * Math.PI * 520 * dt) * 0.65 + Math.sin(2 * Math.PI * 1180 * dt) * 0.45) * Math.exp(-dt * 38) * amp;
      }
    }
    sfx.gachapon_crank = normalizePeak(out, 0.86);
  }
  {
    const dur = 0.24, n = Math.floor(SAMPLE_RATE * dur), rand = mulberry32(1010), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      let v = (Math.sin(2 * Math.PI * 420 * t) + (rand() * 2 - 1) * 0.5) * Math.exp(-t * 95) * 0.7;
      if (t >= 0.032) { const dt = t - 0.032; v += (Math.sin(2 * Math.PI * 880 * dt) * 0.75 + Math.sin(2 * Math.PI * 1760 * dt) * 0.35) * Math.exp(-dt * 14); }
      out[i] = v;
    }
    sfx.latch_lock = normalizePeak(out, 0.86);
  }
  return sfx;
}

function synthesizeZone1MarimbaLoop() {
  const bpm = 120, beats = 32, durSec = (beats * 60) / bpm, totalFrames = Math.round(durSec * SAMPLE_RATE);
  const left = new Float32Array(totalFrames), right = new Float32Array(totalFrames);
  const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function addNote(startBeat, midi, amp, decayRate, timbre, pan) {
    const hz = midiToHz(midi), startFrame = Math.round(((startBeat * 60) / bpm) * SAMPLE_RATE);
    const len = Math.min(totalFrames, Math.round(SAMPLE_RATE * 1.4));
    const panL = Math.cos(((pan + 1) * Math.PI) / 4), panR = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < len; i++) {
      const dt = i / SAMPLE_RATE;
      const env = Math.min(1, dt * (timbre === 'synth' ? 90 : 340)) * Math.exp(-dt * decayRate);
      if (env < 0.0005) break;
      let sample = 0;
      if (timbre === 'marimba') sample = Math.sin(2 * Math.PI * hz * dt) * 0.85 + Math.sin(2 * Math.PI * hz * 4 * dt) * Math.exp(-dt * 24) * 0.16;
      else if (timbre === 'kalimba') sample = Math.sin(2 * Math.PI * hz * dt) * 0.78 + Math.sin(2 * Math.PI * hz * 2.92 * dt) * Math.exp(-dt * 20) * 0.22;
      else if (timbre === 'bass') sample = Math.sin(2 * Math.PI * hz * dt) * 0.85 + Math.sin(2 * Math.PI * hz * 2 * dt) * 0.15;
      else sample = Math.sin(2 * Math.PI * hz * dt) * 0.65 + (4 * Math.abs(((hz * dt) % 1) - 0.5) - 1) * 0.35;
      const idx = (startFrame + i) % totalFrames;
      left[idx] += sample * env * amp * panL;
      right[idx] += sample * env * amp * panR;
    }
  }

  function addWoodTick(startBeat, amp, freq, pan) {
    const startFrame = Math.round(((startBeat * 60) / bpm) * SAMPLE_RATE), len = Math.round(SAMPLE_RATE * 0.07);
    const panL = Math.cos(((pan + 1) * Math.PI) / 4), panR = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < len; i++) {
      const dt = i / SAMPLE_RATE, v = Math.sin(2 * Math.PI * freq * dt) * Math.exp(-dt * 72) * amp;
      const idx = (startFrame + i) % totalFrames;
      left[idx] += v * panL;
      right[idx] += v * panR;
    }
  }

  const chords = [
    { bass: 48, notes: [60, 64, 67, 71] }, { bass: 45, notes: [57, 60, 64, 67] },
    { bass: 41, notes: [53, 57, 60, 64] }, { bass: 43, notes: [55, 59, 62, 67] },
    { bass: 48, notes: [60, 64, 67, 72] }, { bass: 45, notes: [57, 60, 64, 69] },
    { bass: 41, notes: [53, 57, 60, 64] }, { bass: 43, notes: [55, 62, 64, 67] },
  ];
  const melody = [
    [0, 72], [1, 76], [2, 79], [3, 76], [4, 72], [5.5, 74], [6.5, 76], [7.5, 72],
    [8, 69], [9, 72], [10, 76], [11, 74], [12, 74], [13.5, 76], [14.5, 79], [15.5, 76],
    [16, 72], [17, 79], [18, 81], [19, 79], [20, 76], [21.5, 74], [22.5, 72], [23.5, 74],
    [24, 69], [25, 72], [26, 74], [27, 76], [28, 79], [29.5, 76], [30.5, 74], [31.5, 72],
  ];
  for (let bar = 0; bar < 8; bar++) {
    const ch = chords[bar], b0 = bar * 4;
    addNote(b0, ch.bass, 0.34, 3.2, 'bass', 0.0);
    addNote(b0 + 2, ch.bass + 7, 0.22, 4.0, 'bass', -0.1);
    for (let step = 0; step < 8; step++) addNote(b0 + step * 0.5, ch.notes[step % 4], 0.13, 6.2, 'synth', step % 2 === 0 ? -0.35 : 0.35);
    addNote(b0 + 0.5, ch.notes[2] + 12, 0.14, 7.5, 'kalimba', 0.45);
    addNote(b0 + 2.5, ch.notes[1] + 12, 0.14, 7.5, 'kalimba', -0.45);
    addWoodTick(b0 + 1, 0.12, 1120, -0.25);
    addWoodTick(b0 + 3, 0.14, 1380, 0.25);
    addWoodTick(b0 + 3.5, 0.08, 1620, 0.15);
  }
  for (const [beat, midi] of melody) addNote(beat, midi, 0.28, 4.8, 'marimba', -0.12);
  const stereo = new Float32Array(totalFrames * 2);
  for (let i = 0; i < totalFrames; i++) { stereo[i * 2] = left[i]; stereo[i * 2 + 1] = right[i]; }
  return { samples: normalizePeak(stereo, 0.78), durationSec: durSec };
}

async function encodeOpusWithFfmpeg(wavBuffer, outPath, { channels, bitrate, lufsTarget }) {
  const tmpWav = path.join(os.tmpdir(), `tenfold_${crypto.randomUUID()}.wav`);
  await fs.writeFile(tmpWav, wavBuffer);
  try {
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', tmpWav,
      '-af', `loudnorm=I=${lufsTarget}:TP=-1.5:LRA=7`,
      '-ar', '48000', '-ac', String(channels), '-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'on', '-application', 'audio',
      outPath,
    ]);
  } finally {
    await fs.unlink(tmpWav).catch(() => {});
  }
}

/** Convert an SVG string to crisp WebP (<= maxBytes) using sharp. */
async function renderSvgToWebp(svgString, outPath, { width, height, maxBytes, preferLossy = false }) {
  const input = Buffer.from(svgString, 'utf8');
  let buf = null;

  if (!preferLossy) {
    buf = await sharp(input, { density: 72 })
      .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ lossless: true, effort: 6 })
      .toBuffer();
  }

  if (!buf || buf.length > maxBytes) {
    for (const q of [90, 84, 78, 72]) {
      buf = await sharp(input, { density: 72 })
        .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: q, alphaQuality: 100, effort: 6 })
        .toBuffer();
      if (buf.length <= maxBytes) break;
    }
  }

  await fs.writeFile(outPath, buf);
  return buf.length;
}

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const rebuildAudio = process.argv.includes('--rebuild-audio');

  await Promise.all([
    fs.mkdir(OUT_FIGURAS_DIR, { recursive: true }),
    fs.mkdir(OUT_PORTRAITS_DIR, { recursive: true }),
    fs.mkdir(RAW_SVG_DIR, { recursive: true }),
  ]);

  console.log('=== TENFOLD Asset Builder: 15 Bauhaus Risograph Cutout Sheets (512x512) ===');
  let totalFiguraBytes = 0;

  for (const spec of FIGURA_SPECS) {
    const { svg, manifest } = buildFiguraBundle(spec);
    const rawSvgPath = path.join(RAW_SVG_DIR, `${spec.id}.svg`);
    const webpPath = path.join(OUT_FIGURAS_DIR, `${spec.id}.webp`);
    const jsonPath = path.join(OUT_FIGURAS_DIR, `${spec.id}.json`);

    await fs.writeFile(rawSvgPath, svg, 'utf8');
    const bytes = await renderSvgToWebp(svg, webpPath, {
      width: 512,
      height: 512,
      maxBytes: 34 * 1024,
    });
    await fs.writeFile(jsonPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    totalFiguraBytes += bytes;
    const kb = (bytes / 1024).toFixed(1);
    const status = bytes < 35 * 1024 ? 'OK' : 'OVER_BUDGET';
    console.log(`  [${status}] ${spec.id.padEnd(12)} (${spec.family.padEnd(9)}) -> ${kb} KB`);
    if (bytes >= 35 * 1024) {
      throw new Error(`Figura ${spec.id}.webp exceeded 35 KB budget (${bytes} bytes)`);
    }
  }

  console.log('\n=== TENFOLD Assembled Blueprint Portraits (440x260, <= 22 KB each) ===');
  let totalPortraitBytes = 0;

  for (const spec of FIGURA_SPECS) {
    const portraitSvg = buildPortraitSvg(spec);
    const rawPortraitPath = path.join(RAW_SVG_DIR, `portrait_${spec.id}.svg`);
    const outPortraitPath = path.join(OUT_PORTRAITS_DIR, `${spec.id}.webp`);

    await fs.writeFile(rawPortraitPath, portraitSvg, 'utf8');
    const bytes = await renderSvgToWebp(portraitSvg, outPortraitPath, {
      width: 440,
      height: 260,
      maxBytes: 21.5 * 1024,
    });

    totalPortraitBytes += bytes;
    const kb = (bytes / 1024).toFixed(1);
    const status = bytes <= 22 * 1024 ? 'OK' : 'OVER_BUDGET';
    console.log(`  [${status}] portraits/${spec.id.padEnd(12)} -> ${kb} KB`);
    if (bytes > 22 * 1024) {
      throw new Error(`Portrait ${spec.id}.webp exceeded 22 KB budget (${bytes} bytes)`);
    }
  }

  console.log('\n=== TENFOLD Cover Card (480x720) ===');
  const coverSvg = buildCoverSvg();
  await fs.writeFile(path.join(RAW_SVG_DIR, 'cover_2x3.svg'), coverSvg, 'utf8');
  const coverBytes = await renderSvgToWebp(coverSvg, path.join(OUT_ASSETS_DIR, 'cover_2x3.webp'), {
    width: 480,
    height: 720,
    maxBytes: 45 * 1024,
  });
  console.log(`  [OK] cover_2x3.webp -> ${(coverBytes / 1024).toFixed(1)} KB`);

  const hasAudio = await fileExists(path.join(OUT_AUDIO_DIR, 'zone1_marimba_loop.ogg'));
  if (rebuildAudio || !hasAudio) {
    await Promise.all([
      fs.mkdir(OUT_AUDIO_DIR, { recursive: true }),
      fs.mkdir(AUDIO_LEDGER_DIR, { recursive: true }),
    ]);
    console.log('\n=== TENFOLD Acoustic Toy-Box & OP-1 Opus Audio ===');
    const ledgerEntries = [];
    const sfxMap = synthesizeSfxMap();
    for (const [id, samples] of Object.entries(sfxMap)) {
      const outPath = path.join(OUT_AUDIO_DIR, `${id}.ogg`);
      await encodeOpusWithFfmpeg(encodeWav(samples, 1, SAMPLE_RATE), outPath, { channels: 1, bitrate: '24k', lufsTarget: -18 });
      const fileBuf = await fs.readFile(outPath);
      ledgerEntries.push({
        id, file: `public/assets/audio/${id}.ogg`, kind: 'sfx', codec: 'libopus',
        sampleRateHz: 48000, channels: 1, targetLufs: -18,
        durationSec: Number((samples.length / SAMPLE_RATE).toFixed(3)),
        bytes: fileBuf.length, sha256: crypto.createHash('sha256').update(fileBuf).digest('hex'),
      });
    }
    const { samples, durationSec } = synthesizeZone1MarimbaLoop();
    const bgmPath = path.join(OUT_AUDIO_DIR, 'zone1_marimba_loop.ogg');
    await encodeOpusWithFfmpeg(encodeWav(samples, 2, SAMPLE_RATE), bgmPath, { channels: 2, bitrate: '56k', lufsTarget: -19 });
    const bgmBuf = await fs.readFile(bgmPath);
    ledgerEntries.push({
      id: 'zone1_marimba_loop', file: 'public/assets/audio/zone1_marimba_loop.ogg', kind: 'bgm_loop', codec: 'libopus',
      sampleRateHz: 48000, channels: 2, targetLufs: -19, durationSec, seamlessLoop: true,
      bytes: bgmBuf.length, sha256: crypto.createHash('sha256').update(bgmBuf).digest('hex'),
    });
    const ledger = {
      schemaVersion: 1, generatedAt: new Date().toISOString(), generator: 'scripts/build-fallback-cutouts.mjs',
      totalFiles: ledgerEntries.length, totalBytes: ledgerEntries.reduce((a, e) => a + e.bytes, 0), entries: ledgerEntries,
    };
    await fs.writeFile(path.join(AUDIO_LEDGER_DIR, 'opus-ledger.json'), JSON.stringify(ledger, null, 2) + '\n', 'utf8');
  } else {
    console.log('\n=== Audio already exists (pass --rebuild-audio to re-encode) ===');
  }

  console.log(
    `\nDone! 15 Cutouts (${(totalFiguraBytes / 1024).toFixed(1)} KB), 15 Portraits (${(totalPortraitBytes / 1024).toFixed(1)} KB), Cover (${(coverBytes / 1024).toFixed(1)} KB).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
