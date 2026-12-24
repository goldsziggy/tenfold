#!/usr/bin/env node
/**
 * TENFOLD — Procedural Bauhaus Pop-Up x Risograph Cutout & Acoustic Toy-Box Audio Builder
 *
 * Generates:
 *  1. 15 hinged 5-part 512x512 Bauhaus vector-ink SVG cutout sheets -> Assets/raw-svg/<id>.svg
 *  2. Crisp lossless/near-lossless WebP cutout atlases (< 35 KB) -> public/assets/figuras/<id>.webp
 *  3. CutoutRigManifest JSON files -> public/assets/figuras/<id>.json
 *  4. 480x720 Bauhaus Pop-Up cover card -> public/assets/cover_2x3.webp
 *  5. 10 Mono 48kHz Opus SFX (<= 8 KB) + 1 Stereo 48kHz Opus 16s seamless loop (<= 140 KB) -> public/assets/audio/*.ogg
 *  6. Audio mastering ledger -> Assets/audio-ledger/opus-ledger.json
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
const OUT_AUDIO_DIR = path.join(CODE_DIR, 'public', 'assets', 'audio');
const OUT_ASSETS_DIR = path.join(CODE_DIR, 'public', 'assets');
const RAW_SVG_DIR = path.join(WORKSPACE_ROOT, 'Assets', 'raw-svg');
const AUDIO_LEDGER_DIR = path.join(WORKSPACE_ROOT, 'Assets', 'audio-ledger');

// Locked Bauhaus & Teenage Engineering Palette
const P = {
  ink: '#1B1B1B',
  orange: '#FF5A1F',
  cobalt: '#2563EB',
  cream: '#FFFDF6',
  ivory: '#FAF7F0',
  putty: '#DCD8CE',
  puttyLight: '#F0F1F4',
  ochre: '#E5A93C',
  ochreLight: '#F6CF75',
  ochreDark: '#B87C1E',
  forest: '#1B4D3E',
  viridian: '#21614E',
  mint: '#2D936C',
  mintLight: '#6CC08A',
  scarlet: '#D14124',
  scarletLight: '#E8684A',
  scarletDark: '#9A2B15',
  beech: '#E3C598',
  beechMid: '#C89F72',
  beechDark: '#9F7448',
  bakelite: '#F4EFE2',
  bakeliteShade: '#DFD7C4',
  sky: '#4A8FE2',
  purple: '#9B51E0',
  magenta: '#D63E8A',
  indigo: '#3B4CCA',
  teal: '#1F8A8A',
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

/** Shared detailed brass eyelet grommet (48x48 local space, pivot 24,24). */
function brassEyeletSvg() {
  return `
    <circle cx="24" cy="24" r="14" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.6"/>
    <circle cx="24" cy="24" r="10.2" fill="${P.ochreLight}" stroke="${P.ochreDark}" stroke-width="1.5"/>
    <path d="M 16 18 A 10 10 0 0 1 30 16" fill="none" stroke="${P.cream}" stroke-width="2" stroke-linecap="round"/>
    <circle cx="24" cy="24" r="5.2" fill="${P.ink}"/>
    <circle cx="24" cy="24" r="2.2" fill="${P.ivory}"/>
  `;
}

/** Draw domino pips cleanly inside a rectangle with independent X/Y spread. */
function dominoPips(cx, cy, spreadX, count, r = 5.5, color = P.ink, spreadY = spreadX, horizontal6 = false) {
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
  return coords
    .map(([dx, dy]) => `<circle cx="${(cx + dx).toFixed(1)}" cy="${(cy + dy).toFixed(1)}" r="${r}" fill="${color}"/>`)
    .join('');
}

/** Reusable crisp technical-pen font attributes for etched numerals/labels. */
function techText(x, y, text, size = 16, fill = P.ink, extra = '') {
  return `<text x="${x}" y="${y}" dy="0.35em" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="${size}" fill="${fill}" text-anchor="middle" ${extra}>${text}</text>`;
}

/** Build the complete 512x512 SVG + CutoutRigManifest for a Figura definition. */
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
    <pattern id="riso-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="8" stroke="${P.ink}" stroke-opacity="0.11" stroke-width="1.5"/>
    </pattern>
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

// ============================================================================
// ALL 15 ZONE 1 FIGURA SPECIFICATIONS (5 Physical Mathematical Toy Families)
// ============================================================================

const FIGURA_SPECS = [
  // 1. FLAPKIT — 2-Fold Paper Fox (ORIGAMI)
  {
    id: 'flapkit',
    name: 'Flapkit',
    family: 'ORIGAMI',
    joints: { head: [148, 92], wing: [62, 140], limb: [138, 152], eyelet: [142, 114] },
    pivots: { head: [66, 134], wing: [168, 132], limb: [58, 44] },
    motion: { torso: 2, head: 7, wing: 12, limb: 10 },
    svg: {
      torso: `
        <!-- Folded scarlet cardstock fox body -->
        <polygon points="56,144 102,78 158,92 146,184 72,188" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="102,78 158,92 122,148" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="122,148 158,92 146,184" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="56,144 122,148 72,188" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.5"/>
        <!-- Hind folded leg -->
        <polygon points="68,176 92,174 88,212 62,212" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="62,212 88,212 96,204 72,204" fill="${P.ink}"/>
        <!-- Clean dashed 1/2 fold crease line -->
        <line x1="78" y1="112" x2="148" y2="152" stroke="${P.ink}" stroke-width="2" stroke-dasharray="6,4"/>
        ${techText(104, 130, '1/2', 17, P.cream)}
        <polygon points="56,144 102,78 158,92 146,184 72,188" fill="url(#riso-hatch)"/>
      `,
      head: `
        <!-- Crisp origami fox head facing right -->
        <polygon points="48,118 82,42 110,96" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="66,58 84,92 98,90" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
        <polygon points="96,94 126,34 146,98" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="116,54 126,90 136,88" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Snout diamond -->
        <polygon points="48,118 112,92 184,126 116,162 62,148" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="112,92 184,126 116,162" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.5"/>
        <polygon points="164,117 184,126 168,136" fill="${P.ink}"/>
        <!-- Alert origami eyes -->
        <polygon points="118,112 134,116 122,126" fill="${P.ink}"/>
        <circle cx="123" cy="117" r="2.2" fill="${P.cream}"/>
        <line x1="66" y1="134" x2="142" y2="114" stroke="${P.ink}" stroke-width="1.6" stroke-dasharray="4,3"/>
      `,
      wing: `
        <!-- Bushy 2-fold origami fox tail -->
        <polygon points="168,132 104,64 34,92 78,162 152,158" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="104,64 34,92 72,118" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.8"/>
        <line x1="72" y1="118" x2="168" y2="132" stroke="${P.ink}" stroke-width="2.2"/>
        ${techText(114, 128, '2', 18, P.cream)}
      `,
      limb: `
        <!-- Front origami paw -->
        <polygon points="46,36 74,40 84,106 54,106" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="54,94 84,94 94,108 56,108" fill="${P.ink}" stroke="${P.ink}" stroke-width="2.5"/>
        <line x1="60" y1="40" x2="68" y2="94" stroke="${P.ink}" stroke-width="1.8" stroke-dasharray="4,3"/>
      `,
    },
  },

  // 2. BOATLET — Newspaper Skiff (ORIGAMI)
  {
    id: 'boatlet',
    name: 'Boatlet',
    family: 'ORIGAMI',
    joints: { head: [152, 118], wing: [112, 116], limb: [106, 170], eyelet: [112, 146] },
    pivots: { head: [48, 124], wing: [112, 178], limb: [56, 36] },
    zOrder: { wing_flap: 1, base_torso: 2, head_dial: 3, fore_limb: 4 },
    motion: { torso: 3, head: 5, wing: 8, limb: 14 },
    svg: {
      torso: `
        <!-- Folded newsprint boat hull -->
        <polygon points="24,132 204,132 174,196 52,196" fill="${P.ivory}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="24,132 114,158 204,132 174,196 52,196" fill="${P.puttyLight}" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Cobalt waterline stripe -->
        <polygon points="44,176 184,176 174,196 52,196" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Subtle newspaper print rules -->
        <line x1="48" y1="148" x2="96" y2="148" stroke="${P.ink}" stroke-opacity="0.35" stroke-width="2"/>
        <line x1="54" y1="158" x2="98" y2="158" stroke="${P.ink}" stroke-opacity="0.35" stroke-width="2"/>
        <line x1="130" y1="148" x2="178" y2="148" stroke="${P.ink}" stroke-opacity="0.35" stroke-width="2"/>
        <line x1="130" y1="158" x2="172" y2="158" stroke="${P.ink}" stroke-opacity="0.35" stroke-width="2"/>
        <!-- Even-number hull badges -->
        ${techText(84, 186, '2', 15, P.cream)}
        ${techText(114, 186, '|', 14, P.cream)}
        ${techText(144, 186, '4', 15, P.cream)}
        <!-- Paper wave keel stand -->
        <polygon points="62,196 164,196 154,212 72,212" fill="${P.sky}" stroke="${P.ink}" stroke-width="2.5"/>
      `,
      head: `
        <!-- Origami bow mascot & flag pennant -->
        <polygon points="36,116 96,78 136,126 68,144" fill="${P.ivory}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="96,78 136,126 98,136" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Friendly newsprint face -->
        <circle cx="80" cy="112" r="5" fill="${P.ink}"/>
        <circle cx="82" cy="110" r="1.8" fill="${P.cream}"/>
        <path d="M 88 124 Q 98 132 108 122" fill="none" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Orange paper pennant -->
        <line x1="74" y1="90" x2="74" y2="42" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="74,44 128,58 74,74" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.6"/>
        ${techText(92, 58, '2x', 13, P.cream)}
      `,
      wing: `
        <!-- Twin triangular origami newsprint sails -->
        <polygon points="112,34 42,174 112,174" fill="${P.ivory}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="112,34 182,174 112,174" fill="${P.cream}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="112,34 182,174 112,174" fill="url(#riso-hatch)"/>
        <line x1="112" y1="34" x2="112" y2="178" stroke="${P.ink}" stroke-width="3"/>
        <line x1="70" y1="126" x2="104" y2="126" stroke="${P.cobalt}" stroke-width="2.2"/>
        <line x1="120" y1="126" x2="154" y2="126" stroke="${P.cobalt}" stroke-width="2.2"/>
        ${techText(86, 150, 'EVEN', 13, P.cobalt)}
        ${techText(138, 150, '2+2', 14, P.ink)}
      `,
      limb: `
        <!-- Folded cardstock paddle oar -->
        <rect x="48" y="30" width="16" height="58" rx="4" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="40,86 72,86 78,128 34,128" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.8"/>
        <line x1="56" y1="88" x2="56" y2="124" stroke="${P.ink}" stroke-width="2"/>
      `,
    },
  },

  // 3. CRANEFOLD — 1/2 & 1/4 Origami Dragon (ORIGAMI — Reference Board Match!)
  {
    id: 'cranefold',
    name: 'Cranefold',
    family: 'ORIGAMI',
    joints: { head: [152, 86], wing: [96, 102], limb: [136, 150], eyelet: [112, 114] },
    pivots: { head: [54, 146], wing: [134, 184], limb: [48, 36] },
    motion: { torso: 2, head: 6, wing: 13, limb: 9 },
    svg: {
      torso: `
        <!-- Sculpted scarlet cardstock dragon body & folded tail -->
        <polygon points="16,134 54,154 78,144 62,178 28,166" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="62,178 78,144 128,118 158,92 152,158 106,184" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="78,144 128,118 118,164" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.4"/>
        <polygon points="118,164 158,92 152,158" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Hind dragon leg -->
        <polygon points="74,172 102,172 96,212 66,212" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="64,212 98,212 106,204 72,204" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2"/>
        <!-- Origami crease facets -->
        <line x1="78" y1="144" x2="152" y2="158" stroke="${P.ink}" stroke-width="2"/>
        <line x1="128" y1="118" x2="152" y2="158" stroke="${P.ink}" stroke-width="2" stroke-dasharray="5,3"/>
        <!-- Tail tip flare -->
        <polygon points="16,134 32,110 42,142" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.6"/>
      `,
      head: `
        <!-- Origami dragon neck & angular scarlet horned head -->
        <polygon points="36,154 66,144 96,86 64,96" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="64,96 96,86 112,110 56,146" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Horns -->
        <polygon points="84,84 62,36 102,72" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="104,76 92,30 124,72" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Angular dragon snout -->
        <polygon points="82,78 134,68 188,96 154,116 94,108" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="118,108 168,112 146,128 102,120" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.5"/>
        <!-- Eye -->
        <polygon points="122,84 140,86 130,96" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2"/>
        <circle cx="132" cy="89" r="2.2" fill="${P.ink}"/>
      `,
      wing: `
        <!-- Iconic Cranefold wing with 1/2 and 1/4 FOLD crease markings -->
        <polygon points="134,184 26,42 198,64 176,178" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="134,184 96,76 198,64 176,178" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="134,184 96,76 146,130" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Crisp dashed fraction fold lines -->
        <line x1="96" y1="76" x2="176" y2="178" stroke="${P.ink}" stroke-width="2" stroke-dasharray="6,4"/>
        <line x1="198" y1="64" x2="134" y2="184" stroke="${P.ink}" stroke-width="1.8" stroke-dasharray="5,4"/>
        ${techText(156, 98, '1/2', 18, P.ink)}
        ${techText(128, 146, '1/4', 15, P.scarlet)}
        ${techText(130, 162, 'FOLD', 10, P.ink)}
      `,
      limb: `
        <!-- Folded front dragon leg & talons -->
        <polygon points="36,28 66,34 82,88 54,96" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="54,96 82,88 94,116 64,116" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="64,116 98,116 106,108 70,108" fill="${P.ivory}" stroke="${P.ink}" stroke-width="2.2"/>
      `,
    },
  },

  // 4. TRILING — Right-Triangle Sprinter (TANGRAM)
  {
    id: 'triling',
    name: 'Triling',
    family: 'TANGRAM',
    joints: { head: [148, 92], wing: [62, 134], limb: [130, 166], eyelet: [114, 134] },
    pivots: { head: [54, 126], wing: [164, 118], limb: [54, 34] },
    motion: { torso: 3, head: 8, wing: 10, limb: 16 },
    svg: {
      torso: `
        <!-- Stained beechwood + signal-orange 90-degree right triangle body -->
        <polygon points="48,176 164,176 164,68" fill="${P.beech}" stroke="${P.ink}" stroke-width="3.2"/>
        <polygon points="48,176 164,176 112,122" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="48,176 164,176 164,68" fill="url(#riso-hatch)"/>
        <!-- 90-degree carpenter square angle symbol -->
        <polyline points="142,176 142,154 164,154" fill="none" stroke="${P.ink}" stroke-width="2.8"/>
        ${techText(128, 164, '90°', 14, P.cream)}
        ${techText(138, 118, '3', 22, P.ink)}
        <!-- Back sprinting wood leg -->
        <polygon points="66,176 90,176 74,212 52,212" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="2.8"/>
      `,
      head: `
        <!-- Sharp tangram triangle runner head -->
        <polygon points="44,126 98,64 168,118 76,144" fill="${P.orange}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="98,64 134,92 86,108" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Expressive eye -->
        <circle cx="112" cy="108" r="10" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.6"/>
        <circle cx="115" cy="108" r="5" fill="${P.ink}"/>
        <circle cx="117" cy="106" r="1.8" fill="${P.cream}"/>
      `,
      wing: `
        <!-- Trailing stained-wood tangram tail fin -->
        <polygon points="164,118 72,74 108,154" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="3"/>
        <line x1="92" y1="98" x2="148" y2="118" stroke="${P.cream}" stroke-width="2"/>
        ${techText(116, 114, '45°', 13, P.cream)}
      `,
      limb: `
        <!-- Front sprinting beechwood triangle leg -->
        <polygon points="42,28 70,34 86,98 56,98" fill="${P.beech}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="54,96 92,96 86,108 50,108" fill="${P.ink}" stroke="${P.ink}" stroke-width="2.2"/>
      `,
    },
  },

  // 5. TRIGONIX — 7-Piece Tangram Stag (TANGRAM — Reference Board Match!)
  {
    id: 'trigonix',
    name: 'Trigonix',
    family: 'TANGRAM',
    joints: { head: [152, 86], wing: [58, 124], limb: [142, 152], eyelet: [118, 118] },
    pivots: { head: [58, 148], wing: [164, 126], limb: [52, 32] },
    motion: { torso: 2, head: 6, wing: 9, limb: 12 },
    svg: {
      torso: `
        <!-- 7-Piece stained wood tangram stag body -->
        <!-- Piece 1: Cobalt large triangle -->
        <polygon points="62,158 148,88 148,158" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Piece 2: Warm beechwood large triangle -->
        <polygon points="62,158 118,112 118,158" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Piece 3: Signal orange square chest -->
        <polygon points="118,112 162,112 162,158 118,158" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Piece 4: Forest green parallelogram rump -->
        <polygon points="46,118 96,118 76,158 34,158" fill="${P.forest}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Piece 5: Hind tangram leg -->
        <polygon points="56,158 84,158 64,212 46,212" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- 90-degree angle callout -->
        <polyline points="118,144 132,144 132,158" fill="none" stroke="${P.cream}" stroke-width="2.2"/>
        ${techText(140, 134, '90°', 14, P.cream)}
        ${techText(94, 142, '7', 16, P.ink)}
      `,
      head: `
        <!-- Tangram stag neck, head & branching stained-wood antlers -->
        <!-- Piece 6: Neck diamond -->
        <polygon points="44,150 74,98 106,112 76,158" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Piece 7: Head triangle -->
        <polygon points="74,98 158,104 114,132" fill="${P.orange}" stroke="${P.ink}" stroke-width="3"/>
        <circle cx="114" cy="110" r="4.8" fill="${P.ink}"/>
        <circle cx="115.5" cy="108.5" r="1.6" fill="${P.cream}"/>
        <!-- Branching 45° tangram antlers -->
        <polygon points="84,96 64,34 94,76" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="96,94 128,30 118,84" fill="${P.forest}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="104,64 146,48 122,78" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Angle arc marker -->
        <path d="M 76 62 A 22 22 0 0 1 106 60" fill="none" stroke="${P.ink}" stroke-width="1.8" stroke-dasharray="3,2"/>
        ${techText(54, 62, '45°', 13, P.ink)}
      `,
      wing: `
        <!-- Rear tangram crest & 135° angle flap -->
        <polygon points="164,126 112,86 78,124 134,154" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.8"/>
        ${techText(120, 122, '135°', 13, P.ink)}
      `,
      limb: `
        <!-- Front tangram triangle leg -->
        <polygon points="38,24 66,24 84,82 54,82" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="54,82 84,82 70,118 52,118" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.8"/>
      `,
    },
  },

  // 6. DECASTAG — 10-Antler Boss Construct (TANGRAM Boss Ace)
  {
    id: 'decastag',
    name: 'Decastag',
    family: 'TANGRAM',
    joints: { head: [154, 82], wing: [64, 114], limb: [144, 150], eyelet: [122, 118] },
    pivots: { head: [54, 152], wing: [164, 126], limb: [52, 32] },
    motion: { torso: 2, head: 5, wing: 7, limb: 10 },
    svg: {
      torso: `
        <!-- Architect Una's Regal 10-Antler Tangram Boss Body -->
        <polygon points="48,162 118,86 168,108 158,166 56,166" fill="${P.beech}" stroke="${P.ink}" stroke-width="3.2"/>
        <polygon points="48,162 118,86 112,166" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="118,86 168,108 112,166" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="168,108 158,166 112,166" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Hind royal tangram leg -->
        <polygon points="56,166 86,166 72,212 52,212" fill="${P.beechDark}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Chest Boss 10 emblem -->
        <rect x="94" y="122" width="44" height="28" rx="4" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
        ${techText(116, 136, '10', 18, P.scarlet)}
      `,
      head: `
        <!-- Regal Stag Head + Golden Ten-Frame 10-Antler Crown! -->
        <polygon points="38,154 74,98 104,116 68,162" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="74,98 164,108 112,138" fill="${P.beech}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="104,102 164,108 134,124" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.2"/>
        <circle cx="116" cy="112" r="5" fill="${P.ink}"/>
        <circle cx="118" cy="110" r="1.8" fill="${P.ochreLight}"/>
        <!-- Golden 2x5 Ten-Frame Antler Rack (10 countable brass pips!) -->
        <line x1="78" y1="98" x2="72" y2="70" stroke="${P.ink}" stroke-width="4"/>
        <line x1="98" y1="98" x2="112" y2="70" stroke="${P.ink}" stroke-width="4"/>
        <rect x="34" y="24" width="124" height="50" rx="6" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
        <rect x="40" y="30" width="112" height="38" rx="3" fill="${P.cream}" stroke="${P.ink}" stroke-width="2"/>
        <!-- 5x2 Ten-Frame grid lines -->
        <line x1="40" y1="49" x2="152" y2="49" stroke="${P.ink}" stroke-width="1.8"/>
        <line x1="62.4" y1="30" x2="62.4" y2="68" stroke="${P.ink}" stroke-width="1.8"/>
        <line x1="84.8" y1="30" x2="84.8" y2="68" stroke="${P.ink}" stroke-width="1.8"/>
        <line x1="107.2" y1="30" x2="107.2" y2="68" stroke="${P.ink}" stroke-width="1.8"/>
        <line x1="129.6" y1="30" x2="129.6" y2="68" stroke="${P.ink}" stroke-width="1.8"/>
        <!-- 10 countable pips inside the Ten-Frame crown -->
        ${[0, 1, 2, 3, 4].map((c) => `
          <circle cx="${51.2 + c * 22.4}" cy="39.5" r="5.5" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="1.5"/>
          <circle cx="${51.2 + c * 22.4}" cy="58.5" r="5.5" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="1.5"/>
        `).join('')}
      `,
      wing: `
        <!-- Geometric royal tangram mantle & tail banner -->
        <polygon points="168,126 88,62 46,128 118,162" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="168,126 88,62 118,162" fill="${P.forest}" stroke="${P.ink}" stroke-width="2.5"/>
        ${techText(104, 118, '5+5', 16, P.cream)}
      `,
      limb: `
        <!-- Sturdy front stag tangram leg -->
        <polygon points="36,24 68,24 80,78 52,78" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
        <polygon points="52,78 80,78 72,118 50,118" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
      `,
    },
  },

  // 7. PIPCUB — [2|3] Tumbling Domino Pup (DOMINO)
  {
    id: 'pipcub',
    name: 'Pipcub',
    family: 'DOMINO',
    joints: { head: [150, 108], wing: [56, 134], limb: [138, 166], eyelet: [116, 146] },
    pivots: { head: [54, 132], wing: [168, 134], limb: [52, 30] },
    motion: { torso: 3, head: 8, wing: 15, limb: 14 },
    svg: {
      torso: `
        <!-- Cream-and-ebony [2|3] bakelite domino body showing 3 pips -->
        <rect x="46" y="102" width="122" height="78" rx="14" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3.2"/>
        <rect x="52" y="108" width="110" height="66" rx="10" fill="${P.cream}" stroke="${P.bakeliteShade}" stroke-width="2"/>
        <!-- Center domino bar separating 2-head & 3-body -->
        <line x1="106" y1="108" x2="106" y2="174" stroke="${P.ink}" stroke-width="3"/>
        <!-- Left half: 3 pips | Right half: 2 pips (total 5!) -->
        ${dominoPips(78, 141, 16, 3, 6, P.ink)}
        ${dominoPips(136, 141, 14, 2, 6, P.orange)}
        <!-- Back pup domino paw -->
        <rect x="58" y="176" width="28" height="36" rx="8" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3"/>
        <circle cx="72" cy="196" r="4" fill="${P.ink}"/>
      `,
      head: `
        <!-- Cute tumbling bakelite domino pup head -->
        <rect x="48" y="72" width="106" height="84" rx="16" fill="${P.cream}" stroke="${P.ink}" stroke-width="3.2"/>
        <!-- Floppy bakelite ear -->
        <rect x="42" y="84" width="28" height="58" rx="10" fill="${P.ink}" stroke="${P.ink}" stroke-width="2.8"/>
        <circle cx="56" cy="112" r="4.5" fill="${P.cream}"/>
        <!-- Eyes & cute nose -->
        <circle cx="102" cy="108" r="6.5" fill="${P.ink}"/>
        <circle cx="132" cy="108" r="6.5" fill="${P.ink}"/>
        <circle cx="104" cy="106" r="2.2" fill="${P.cream}"/>
        <circle cx="134" cy="106" r="2.2" fill="${P.cream}"/>
        <rect x="112" y="120" width="14" height="10" rx="4" fill="${P.ink}"/>
        <path d="M 108 138 Q 119 148 130 138" fill="none" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Top forehead [2|3] collar badge -->
        <rect x="84" y="54" width="44" height="22" rx="5" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.4"/>
        ${techText(106, 65, '2+3', 13, P.ink)}
      `,
      wing: `
        <!-- Wagging bakelite domino tail -->
        <rect x="108" y="96" width="66" height="28" rx="10" transform="rotate(-24 168 134)" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3"/>
        <circle cx="132" cy="116" r="5" fill="${P.ink}"/>
      `,
      limb: `
        <!-- Front pup domino paw -->
        <rect x="38" y="24" width="32" height="58" rx="10" fill="${P.cream}" stroke="${P.ink}" stroke-width="3"/>
        <circle cx="54" cy="60" r="5" fill="${P.ink}"/>
      `,
    },
  },

  // 8. SNAKEEYES — [1|1] Twin-Pip Viper (DOMINO)
  {
    id: 'snakeeyes',
    name: 'Snakeeyes',
    family: 'DOMINO',
    joints: { head: [148, 92], wing: [56, 152], limb: [120, 178], eyelet: [112, 134] },
    pivots: { head: [54, 134], wing: [168, 136], limb: [60, 28] },
    motion: { torso: 3, head: 9, wing: 12, limb: 7 },
    svg: {
      torso: `
        <!-- Coiled Forest Green & Pure Cream [1|1] bakelite domino segments -->
        <rect x="44" y="148" width="128" height="58" rx="14" fill="${P.forest}" stroke="${P.ink}" stroke-width="3.2"/>
        <rect x="56" y="156" width="104" height="42" rx="9" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
        <line x1="108" y1="156" x2="108" y2="198" stroke="${P.ink}" stroke-width="3"/>
        <!-- Lower coil [1|1] twin pips -->
        ${dominoPips(82, 177, 0, 1, 7.5, P.forest)}
        ${dominoPips(134, 177, 0, 1, 7.5, P.forest)}
        <!-- Upper rising domino coil -->
        <rect x="82" y="88" width="76" height="66" rx="12" fill="${P.forest}" stroke="${P.ink}" stroke-width="3.2"/>
        <rect x="92" y="96" width="56" height="50" rx="8" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
        ${dominoPips(120, 121, 0, 1, 8, P.scarlet)}
      `,
      head: `
        <!-- Twin-Pip Cobra Hood Domino Head -->
        <rect x="46" y="72" width="104" height="72" rx="14" fill="${P.forest}" stroke="${P.ink}" stroke-width="3.2"/>
        <rect x="56" y="82" width="84" height="52" rx="9" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
        <line x1="98" y1="82" x2="98" y2="134" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Iconic Snake-Eyes [1|1] glowing pips as eyes! -->
        <circle cx="77" cy="108" r="8.5" fill="${P.ink}"/>
        <circle cx="79" cy="105" r="2.6" fill="${P.ochreLight}"/>
        <circle cx="119" cy="108" r="8.5" fill="${P.ink}"/>
        <circle cx="121" cy="105" r="2.6" fill="${P.ochreLight}"/>
        <!-- Forked scarlet paper tongue -->
        <polyline points="150,116 184,116 198,106" fill="none" stroke="${P.scarlet}" stroke-width="3.5"/>
        <polyline points="184,116 198,126" fill="none" stroke="${P.scarlet}" stroke-width="3.5"/>
      `,
      wing: `
        <!-- Curling bakelite rattle tile tail -->
        <rect x="78" y="88" width="92" height="46" rx="12" transform="rotate(-18 168 136)" fill="${P.forest}" stroke="${P.ink}" stroke-width="3"/>
        <rect x="88" y="96" width="72" height="30" rx="7" transform="rotate(-18 168 136)" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.2"/>
        <circle cx="124" cy="124" r="6" fill="${P.ink}"/>
      `,
      limb: `
        <!-- Front ground-slide domino skid -->
        <rect x="34" y="20" width="72" height="28" rx="9" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="2.8"/>
        ${dominoPips(54, 34, 0, 1, 4.5, P.ink)}
        ${dominoPips(86, 34, 0, 1, 4.5, P.ink)}
      `,
    },
  },

  // 9. CLACKSTACK — Articulated Domino Golem (DOMINO — Reference Board Match!)
  {
    id: 'clackstack',
    name: 'Clackstack',
    family: 'DOMINO',
    joints: { head: [112, 74], wing: [62, 92], limb: [162, 96], eyelet: [158, 98] },
    pivots: { head: [112, 166], wing: [154, 52], limb: [46, 44] },
    motion: { torso: 2, head: 4, wing: 10, limb: 11 },
    svg: {
      torso: `
        <!-- Articulated Bakelite Domino Golem Torso ([4|6] = 10 Pips!) -->
        <rect x="60" y="66" width="104" height="92" rx="12" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3.2"/>
        <rect x="68" y="74" width="88" height="76" rx="8" fill="${P.cream}" stroke="${P.bakeliteShade}" stroke-width="2"/>
        <!-- Horizontal domino chest bar -->
        <line x1="68" y1="112" x2="156" y2="112" stroke="${P.ink}" stroke-width="3"/>
        <!-- Upper chest: 4 pips | Lower chest: 6 pips = 10 total! -->
        ${dominoPips(112, 93, 24, 4, 4.8, P.ink, 9)}
        ${dominoPips(112, 131, 26, 6, 4.8, P.ink, 9, true)}
        <!-- Blocky Domino Legs -->
        <rect x="64" y="160" width="40" height="52" rx="8" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3"/>
        <line x1="64" y1="186" x2="104" y2="186" stroke="${P.ink}" stroke-width="2.4"/>
        ${dominoPips(84, 173, 8, 2, 3.6, P.ink, 5)}
        ${dominoPips(84, 199, 0, 1, 3.6, P.ink, 0)}
        <rect x="120" y="160" width="40" height="52" rx="8" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3"/>
        <line x1="120" y1="186" x2="160" y2="186" stroke="${P.ink}" stroke-width="2.4"/>
        ${dominoPips(140, 173, 8, 2, 3.6, P.ink, 5)}
        ${dominoPips(140, 199, 8, 2, 3.6, P.ink, 5)}
      `,
      head: `
        <!-- Blocky Bakelite Domino Golem Head -->
        <rect x="74" y="88" width="76" height="76" rx="12" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3.2"/>
        <rect x="82" y="96" width="60" height="60" rx="8" fill="${P.cream}" stroke="${P.bakeliteShade}" stroke-width="2"/>
        <!-- Twin pip eyes & horizontal divider mouth -->
        <circle cx="98" cy="118" r="6" fill="${P.ink}"/>
        <circle cx="126" cy="118" r="6" fill="${P.ink}"/>
        <line x1="90" y1="138" x2="134" y2="138" stroke="${P.ink}" stroke-width="3.5"/>
        <!-- Top balance-10 crown marker -->
        <rect x="92" y="64" width="40" height="24" rx="5" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.6"/>
        ${techText(112, 76, '10', 14, P.ink)}
      `,
      wing: `
        <!-- Heavy articulated rear domino arm -->
        <rect x="116" y="34" width="46" height="96" rx="10" transform="rotate(14 154 52)" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3"/>
        <line x1="112" y1="86" x2="156" y2="96" stroke="${P.ink}" stroke-width="2.6"/>
        ${dominoPips(138, 66, 9, 2, 4.5, P.ink)}
        ${dominoPips(126, 110, 9, 3, 4.5, P.ink)}
      `,
      limb: `
        <!-- Heavy articulated front domino fist arm -->
        <rect x="26" y="28" width="46" height="104" rx="10" fill="${P.cream}" stroke="${P.ink}" stroke-width="3.2"/>
        <line x1="26" y1="80" x2="72" y2="80" stroke="${P.ink}" stroke-width="2.8"/>
        ${dominoPips(49, 54, 11, 2, 4.8, P.ink)}
        ${dominoPips(49, 106, 11, 3, 4.8, P.ink)}
      `,
    },
  },

  // 10. TAPELASH — Tape-Measure Chameleon (METROLOG — Reference Board Match!)
  {
    id: 'tapelash',
    name: 'Tapelash',
    family: 'METROLOG',
    joints: { head: [154, 116], wing: [62, 136], limb: [138, 166], eyelet: [112, 134] },
    pivots: { head: [46, 128], wing: [164, 126], limb: [52, 28] },
    motion: { torso: 2, head: 7, wing: 10, limb: 12 },
    svg: {
      torso: `
        <!-- Yellow Steel Carpenter-Tape Casing Chameleon Body -->
        <path d="M 48 164 C 46 92, 110 72, 162 106 L 166 168 L 54 168 Z" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3.2"/>
        <!-- Steel ruler graduation ticks along curved back -->
        <path d="M 56 140 C 64 98, 114 82, 156 108" fill="none" stroke="${P.ink}" stroke-width="2"/>
        <line x1="84" y1="95" x2="88" y2="112" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="106" y1="90" x2="108" y2="108" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="128" y1="94" x2="126" y2="112" stroke="${P.ink}" stroke-width="2.2"/>
        ${techText(96, 118, '2', 13, P.ink)}
        ${techText(118, 118, '3', 13, P.ink)}
        <!-- Circular carpenter-tape center casing & black clip -->
        <circle cx="110" cy="134" r="30" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.8"/>
        <rect x="98" y="114" width="24" height="38" rx="6" fill="${P.ink}"/>
        <circle cx="110" cy="134" r="7" fill="${P.ochre}"/>
        <!-- Back chameleon foot -->
        <path d="M 64 168 L 58 206 L 86 208 L 86 168 Z" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.8"/>
      `,
      head: `
        <!-- Chameleon Head + Uncoiling 1-5 Inch Yellow Steel Tape Tongue! -->
        <polygon points="36,138 56,74 118,104 104,150 42,150" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3.2"/>
        <polygon points="56,74 96,94 64,114" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Iconic Turret Chameleon Eye -->
        <circle cx="82" cy="112" r="18" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.8"/>
        <circle cx="84" cy="112" r="10" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.4"/>
        <circle cx="86" cy="112" r="5" fill="${P.ink}"/>
        <!-- Uncoiling Steel Tape Tongue (1..5 numbered!) -->
        <rect x="98" y="128" width="114" height="22" rx="2" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Hook tip at end of carpenter tape -->
        <polygon points="212,126 222,126 222,158 212,158" fill="${P.putty}" stroke="${P.ink}" stroke-width="2.6"/>
        ${[1, 2, 3, 4, 5].map((n, i) => `
          <line x1="${116 + i * 20}" y1="128" x2="${116 + i * 20}" y2="136" stroke="${P.ink}" stroke-width="2"/>
          ${techText(109 + i * 20, 141, String(n), 11, P.ink)}
        `).join('')}
      `,
      wing: `
        <!-- Coiled Yellow Steel Tape Spiral Tail -->
        <circle cx="112" cy="126" r="48" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3.2"/>
        <circle cx="112" cy="126" r="32" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.8"/>
        <circle cx="112" cy="126" r="16" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.6"/>
        <circle cx="112" cy="126" r="5" fill="${P.ink}"/>
        <!-- Ruler ticks around spiral -->
        <line x1="112" y1="78" x2="112" y2="88" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="150" y1="100" x2="142" y2="106" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="74" y1="100" x2="82" y2="106" stroke="${P.ink}" stroke-width="2.2"/>
        <line x1="112" y1="164" x2="112" y2="174" stroke="${P.ink}" stroke-width="2.2"/>
      `,
      limb: `
        <!-- Grasping chameleon front limb -->
        <path d="M 38 22 L 66 24 L 78 68 L 92 78 L 50 82 L 44 66 Z" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
      `,
    },
  },

  // 11. METROWL — Protractor & Pendulum Owl (METROLOG — Reference Board Match!)
  {
    id: 'metrowl',
    name: 'Metrowl',
    family: 'METROLOG',
    joints: { head: [112, 86], wing: [62, 118], limb: [162, 118], eyelet: [112, 144] },
    pivots: { head: [112, 152], wing: [166, 116], limb: [24, 96] },
    zOrder: { wing_flap: 1, base_torso: 2, fore_limb: 3, head_dial: 4 },
    motion: { torso: 2, head: 6, wing: 12, limb: 12 },
    svg: {
      torso: `
        <!-- Beechwood & Brass Clockwork Pendulum Owl Torso -->
        <ellipse cx="112" cy="140" rx="58" ry="60" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="3.2"/>
        <ellipse cx="112" cy="144" rx="44" ry="44" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Exposed clockwork gears -->
        <circle cx="94" cy="128" r="14" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.4"/>
        <circle cx="94" cy="128" r="5" fill="${P.ink}"/>
        <circle cx="128" cy="128" r="14" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.4"/>
        <circle cx="128" cy="128" r="5" fill="${P.ink}"/>
        <!-- Brass pendulum bob core -->
        <line x1="112" y1="138" x2="112" y2="168" stroke="${P.ink}" stroke-width="3"/>
        <circle cx="112" cy="170" r="11" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Wooden owl talons -->
        <polygon points="82,196 96,196 102,212 76,212" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.6"/>
        <polygon points="128,196 142,196 148,212 122,212" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.6"/>
      `,
      head: `
        <!-- Protractor-Brow Owl Head with 180-degree dial collar -->
        <path d="M 56 122 A 56 54 0 0 1 168 122 Q 168 164 112 164 Q 56 164 56 122 Z" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="3.2"/>
        <!-- Swept ear tufts -->
        <polygon points="64,88 46,56 96,74" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.8"/>
        <polygon points="160,88 178,56 128,74" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Large clock-dial owl eyes -->
        <circle cx="90" cy="116" r="22" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.8"/>
        <circle cx="134" cy="116" r="22" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.8"/>
        <circle cx="92" cy="116" r="9" fill="${P.ink}"/>
        <circle cx="136" cy="116" r="9" fill="${P.ink}"/>
        <circle cx="95" cy="113" r="3" fill="${P.ochreLight}"/>
        <circle cx="139" cy="113" r="3" fill="${P.ochreLight}"/>
        <!-- Brass triangle beak -->
        <polygon points="104,126 120,126 112,146" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.6"/>
      `,
      wing: `
        <!-- Left 180-Degree Brass/Ivory Protractor Wing -->
        <path d="M 166 116 L 56 116 A 70 70 0 0 1 166 56 Z" fill="${P.ivory}" stroke="${P.ink}" stroke-width="3"/>
        <path d="M 166 116 L 86 116 A 40 40 0 0 1 166 80 Z" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.4"/>
        <line x1="112" y1="74" x2="122" y2="86" stroke="${P.ink}" stroke-width="2"/>
        <line x1="84" y1="90" x2="96" y2="98" stroke="${P.ink}" stroke-width="2"/>
        ${techText(124, 96, '180°', 13, P.ink)}
      `,
      limb: `
        <!-- Right 180-Degree Brass/Ivory Protractor Wing -->
        <path d="M 24 96 L 134 96 A 70 70 0 0 0 24 36 Z" fill="${P.ivory}" stroke="${P.ink}" stroke-width="3"/>
        <path d="M 24 96 L 104 96 A 40 40 0 0 0 24 60 Z" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.4"/>
        <line x1="78" y1="54" x2="68" y2="66" stroke="${P.ink}" stroke-width="2"/>
        <line x1="106" y1="70" x2="94" y2="78" stroke="${P.ink}" stroke-width="2"/>
        ${techText(66, 76, '90°', 13, P.ink)}
      `,
    },
  },

  // 12. UNIT-MITE — [1] Single Base-10 Cube (TEN-BLOCK)
  {
    id: 'unitmite',
    name: 'Unit-Mite',
    family: 'TEN-BLOCK',
    joints: { head: [112, 86], wing: [62, 134], limb: [148, 168], eyelet: [112, 134] },
    pivots: { head: [112, 148], wing: [164, 118], limb: [48, 28] },
    motion: { torso: 3, head: 9, wing: 14, limb: 14 },
    svg: {
      torso: `
        <!-- Isometric Single Beechwood [1] Base-10 Unit Cube -->
        <!-- Top beveled face -->
        <polygon points="56,98 82,76 168,76 142,98" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="3"/>
        <!-- Right isometric side face -->
        <polygon points="142,98 168,76 168,162 142,184" fill="${P.beechMid}" stroke="${P.ink}" stroke-width="3"/>
        <!-- Front main unit face -->
        <rect x="56" y="98" width="86" height="86" rx="5" fill="${P.beech}" stroke="${P.ink}" stroke-width="3.2"/>
        <rect x="64" y="106" width="70" height="70" rx="3" fill="#F3E5AB" stroke="${P.beechDark}" stroke-width="2"/>
        <!-- Laser-etched giant [1] -->
        ${techText(99, 144, '1', 42, P.ink)}
        <!-- Back little wooden peg foot -->
        <rect x="68" y="184" width="24" height="28" rx="8" fill="${P.beechDark}" stroke="${P.ink}" stroke-width="2.8"/>
      `,
      head: `
        <!-- Expressive Unit-Mite Eyes & Brass Antenna Crest -->
        <line x1="112" y1="128" x2="112" y2="74" stroke="${P.ink}" stroke-width="3.5"/>
        <circle cx="112" cy="66" r="14" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.8"/>
        ${techText(112, 66, '+1', 12, P.cream)}
        <!-- Cute visor-eyes riding top of cube -->
        <rect x="74" y="114" width="76" height="36" rx="14" fill="${P.cream}" stroke="${P.ink}" stroke-width="3"/>
        <circle cx="96" cy="132" r="6.5" fill="${P.ink}"/>
        <circle cx="128" cy="132" r="6.5" fill="${P.ink}"/>
        <circle cx="98" cy="130" r="2.2" fill="${P.cream}"/>
        <circle cx="130" cy="130" r="2.2" fill="${P.cream}"/>
      `,
      wing: `
        <!-- Tiny paper "UNIT" badge flap -->
        <polygon points="164,118 112,86 102,138 158,144" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.8"/>
        ${techText(132, 118, '1x', 14, P.ink)}
      `,
      limb: `
        <!-- Bouncy front wooden foot -->
        <rect x="34" y="20" width="28" height="44" rx="10" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
      `,
    },
  },

  // 13. FIVEBAR — 5-Unit Mint Rod Caterpillar (TEN-BLOCK)
  {
    id: 'fivebar',
    name: 'Fivebar',
    family: 'TEN-BLOCK',
    joints: { head: [176, 134], wing: [36, 146], limb: [134, 174], eyelet: [112, 146] },
    pivots: { head: [42, 126], wing: [168, 124], limb: [52, 24] },
    motion: { torso: 3, head: 8, wing: 12, limb: 14 },
    svg: {
      torso: `
        <!-- 5-Unit Cuisenaire Mint Rod Caterpillar (5 countable numbered cubes!) -->
        ${[0, 1, 2, 3, 4].map((i) => {
          const x = 24 + i * 36;
          const y = 122 + (i % 2 === 0 ? 0 : -6);
          const fill = i % 2 === 0 ? P.mint : P.mintLight;
          return `
            <polygon points="${x},${y} ${x + 10},${y - 10} ${x + 44},${y - 10} ${x + 34},${y}" fill="${P.mintLight}" stroke="${P.ink}" stroke-width="2.6"/>
            <rect x="${x}" y="${y}" width="34" height="52" rx="4" fill="${fill}" stroke="${P.ink}" stroke-width="3"/>
            ${techText(x + 17, y + 26, String(i + 1), 18, P.cream)}
          `;
        }).join('')}
        <!-- Little wooden peg caterpillar feet -->
        <circle cx="46" cy="186" r="10" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.8"/>
        <circle cx="88" cy="186" r="10" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.8"/>
        <circle cx="166" cy="186" r="10" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.8"/>
      `,
      head: `
        <!-- Joyful Caterpillar Front Cap & Antennae -->
        <rect x="30" y="92" width="66" height="66" rx="14" fill="${P.mint}" stroke="${P.ink}" stroke-width="3.2"/>
        <line x1="56" y1="92" x2="46" y2="56" stroke="${P.ink}" stroke-width="3"/>
        <line x1="78" y1="92" x2="94" y2="56" stroke="${P.ink}" stroke-width="3"/>
        <circle cx="46" cy="54" r="7" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.4"/>
        <circle cx="94" cy="54" r="7" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.4"/>
        <!-- Smiling face -->
        <circle cx="56" cy="120" r="6" fill="${P.ink}"/>
        <circle cx="80" cy="120" r="6" fill="${P.ink}"/>
        <circle cx="58" cy="118" r="2" fill="${P.cream}"/>
        <circle cx="82" cy="118" r="2" fill="${P.cream}"/>
        <path d="M 56 138 Q 68 148 80 138" fill="none" stroke="${P.ink}" stroke-width="2.8"/>
      `,
      wing: `
        <!-- Tail badge showing +5 = 10 partner hint -->
        <polygon points="168,124 114,96 106,144 162,148" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2.8"/>
        ${techText(136, 124, '5', 18, P.ink)}
      `,
      limb: `
        <!-- Front animated wooden caterpillar foot -->
        <rect x="38" y="16" width="28" height="36" rx="12" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
      `,
    },
  },

  // 14. NINEBRIDGE — 9-Unit Arch Hound (TEN-BLOCK)
  {
    id: 'ninebridge',
    name: 'Ninebridge',
    family: 'TEN-BLOCK',
    joints: { head: [168, 108], wing: [46, 128], limb: [152, 166], eyelet: [112, 118] },
    pivots: { head: [44, 134], wing: [168, 126], limb: [48, 28] },
    motion: { torso: 2, head: 6, wing: 12, limb: 10 },
    svg: {
      torso: `
        <!-- 9-Unit Scarlet & Beechwood Arch Hound (9 numbered cubes + dashed [+1?] ghost socket!) -->
        <!-- Left pillar: cubes 1, 2, 3 -->
        ${[
          { n: 1, x: 46, y: 174, c: P.beech },
          { n: 2, x: 46, y: 140, c: P.scarlet },
          { n: 3, x: 46, y: 106, c: P.beech },
          // Arch span: cubes 4, 5, 6
          { n: 4, x: 80, y: 94, c: P.scarlet },
          { n: 5, x: 114, y: 94, c: P.scarletLight },
          { n: 6, x: 148, y: 106, c: P.beech },
          // Right pillar: cubes 7, 8, 9
          { n: 7, x: 148, y: 140, c: P.scarlet },
          { n: 8, x: 80, y: 128, c: P.ochre },
          { n: 9, x: 114, y: 128, c: P.beechMid },
        ].map((b) => `
          <rect x="${b.x}" y="${b.y}" width="32" height="32" rx="4" fill="${b.c}" stroke="${P.ink}" stroke-width="2.8"/>
          ${techText(b.x + 16, b.y + 16, String(b.n), 15, b.c === P.scarlet ? P.cream : P.ink)}
        `).join('')}
        <!-- Missing 10th Cube Ghost Socket [+1?] atop the arch! -->
        <rect x="97" y="54" width="34" height="34" rx="5" fill="${P.cream}" fill-opacity="0.7" stroke="${P.cobalt}" stroke-width="2.6" stroke-dasharray="5,3"/>
        ${techText(114, 71, '+1?', 13, P.cobalt)}
      `,
      head: `
        <!-- Boxy Beechwood & Scarlet Arch-Hound Head -->
        <rect x="36" y="88" width="94" height="68" rx="10" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3.2"/>
        <rect x="44" y="96" width="78" height="52" rx="6" fill="${P.beech}" stroke="${P.ink}" stroke-width="2.2"/>
        <!-- Blocky hound ear -->
        <rect x="38" y="64" width="28" height="44" rx="6" fill="${P.scarletDark}" stroke="${P.ink}" stroke-width="2.8"/>
        <!-- Eyes & snout -->
        <circle cx="96" cy="118" r="6" fill="${P.ink}"/>
        <circle cx="98" cy="116" r="2" fill="${P.cream}"/>
        <rect x="122" y="114" width="22" height="24" rx="6" fill="${P.ink}"/>
        <line x1="88" y1="138" x2="114" y2="138" stroke="${P.ink}" stroke-width="2.8"/>
      `,
      wing: `
        <!-- Wagging wooden block tail -->
        <polygon points="168,126 116,84 102,118 158,144" fill="${P.scarlet}" stroke="${P.ink}" stroke-width="3"/>
        ${techText(134, 114, '9', 16, P.cream)}
      `,
      limb: `
        <!-- Front arch pillar paw -->
        <rect x="34" y="16" width="32" height="44" rx="6" fill="${P.beech}" stroke="${P.ink}" stroke-width="3"/>
        <rect x="34" y="48" width="38" height="14" rx="4" fill="${P.ink}"/>
      `,
    },
  },

  // 15. RODTOWER-10 — 10-Unit Modular Ten-Rod (TEN-BLOCK — Reference Board Match!)
  {
    id: 'rodtower10',
    name: 'Rodtower-10',
    family: 'TEN-BLOCK',
    joints: { head: [112, 34], wing: [74, 114], limb: [150, 114], eyelet: [112, 120] },
    pivots: { head: [112, 166], wing: [158, 116], limb: [32, 86] },
    motion: { torso: 1.5, head: 5, wing: 8, limb: 9 },
    svg: {
      torso: `
        <!-- Iconic 10-Unit Stacked Rainbow Cuisenaire Ten-Rod Tower (1..10!) -->
        ${[
          { n: 1, c: P.scarlet },
          { n: 2, c: P.orange },
          { n: 3, c: '#F2C94C' },
          { n: 4, c: P.mint },
          { n: 5, c: P.sky },
          { n: 6, c: P.indigo },
          { n: 7, c: P.magenta },
          { n: 8, c: P.beechDark },
          { n: 9, c: P.ochre },
          { n: 10, c: P.teal },
        ].map((seg, i) => {
          const y = 30 + i * 18;
          const darkText = seg.n === 3 || seg.n === 9;
          return `
            <polygon points="138,${y} 152,${y - 6} 152,${y + 12} 138,${y + 18}" fill="${seg.c}" fill-opacity="0.8" stroke="${P.ink}" stroke-width="2.2"/>
            <rect x="86" y="${y}" width="52" height="18" fill="${seg.c}" stroke="${P.ink}" stroke-width="2.4"/>
            ${techText(112, y + 9, String(seg.n), 13, darkText ? P.ink : P.cream)}
          `;
        }).join('')}
        <!-- Top isometric cap -->
        <polygon points="86,30 100,22 152,22 138,30" fill="${P.scarletLight}" stroke="${P.ink}" stroke-width="2.6"/>
        <!-- Grounded pedestal trim -->
        <rect x="78" y="206" width="76" height="8" rx="3" fill="${P.ink}"/>
      `,
      head: `
        <!-- Gleaming Golden Ten-Rod Sentinel Crown & Eyes -->
        <rect x="78" y="102" width="68" height="58" rx="10" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3.2"/>
        <polygon points="86,102 98,74 112,96 126,74 138,102" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.8"/>
        <rect x="88" y="114" width="48" height="28" rx="6" fill="${P.ink}"/>
        <circle cx="102" cy="128" r="5" fill="${P.ochreLight}"/>
        <circle cx="122" cy="128" r="5" fill="${P.ochreLight}"/>
      `,
      wing: `
        <!-- Left Magnetic Measurement Bracket [10] -->
        <path d="M 158 58 L 122 58 L 122 174 L 158 174" fill="none" stroke="${P.ochre}" stroke-width="8"/>
        <path d="M 158 58 L 122 58 L 122 174 L 158 174" fill="none" stroke="${P.ink}" stroke-width="2.8"/>
        <rect x="86" y="98" width="44" height="34" rx="6" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.8"/>
        ${techText(108, 115, '10x', 15, P.cobalt)}
      `,
      limb: `
        <!-- Right Modular Magnetic Side-Cube Arm -->
        <rect x="26" y="64" width="42" height="42" rx="6" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
        <rect x="36" y="110" width="32" height="32" rx="6" fill="${P.orange}" stroke="${P.ink}" stroke-width="2.8"/>
        ${techText(47, 85, '10', 16, P.ink)}
      `,
    },
  },
];

// ============================================================================
// 480x720 BAUHAUS POP-UP COVER CARD (cover_2x3.webp)
// ============================================================================

function buildCoverSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720" viewBox="0 0 480 720">
  <defs>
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

  <!-- 4 Brass Corner Eyelets -->
  ${[[46, 48], [434, 48], [46, 672], [434, 672]].map(([cx, cy]) => `
    <circle cx="${cx}" cy="${cy}" r="8" fill="${P.ochre}" stroke="${P.ink}" stroke-width="2"/>
    <circle cx="${cx}" cy="${cy}" r="3" fill="${P.ink}"/>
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
  <polygon points="44,492 436,492 436,512 44,512" fill="${P.beechDark}" stroke="${P.ink}" stroke-width="3"/>
  <!-- Cardboard Grid Squares -->
  <line x1="240" y1="398" x2="240" y2="492" stroke="${P.ink}" stroke-width="2.5"/>
  <line x1="142" y1="398" x2="122" y2="492" stroke="${P.ink}" stroke-opacity="0.45" stroke-width="1.8"/>
  <line x1="338" y1="398" x2="358" y2="492" stroke="${P.ink}" stroke-opacity="0.45" stroke-width="1.8"/>
  <line x1="64" y1="444" x2="416" y2="444" stroke="${P.ink}" stroke-opacity="0.45" stroke-width="1.8"/>

  <!-- Tile Number Callouts [2] and [7] placed cleanly in foreground -->
  <rect x="138" y="458" width="34" height="26" rx="4" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.2"/>
  ${techText(155, 471, '2', 17, P.ink)}
  <rect x="308" y="458" width="34" height="26" rx="4" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.2"/>
  ${techText(325, 471, '7', 17, P.ink)}

  <!-- Cobalt Blueprint Measurement Arc: 7 - 2 = GAP 5! -->
  <path d="M 136 336 Q 240 232 344 316" fill="none" stroke="${P.cobalt}" stroke-width="5" stroke-dasharray="10,6"/>
  <polygon points="348,320 332,304 328,324" fill="${P.cobalt}"/>
  <rect x="148" y="244" width="184" height="36" rx="18" fill="${P.cobalt}" stroke="${P.ink}" stroke-width="2.8"/>
  ${techText(240, 262, '7 - 2 = GAP 5!', 17, P.cream)}

  <!-- LEFT HERO: Tapelash Silhouette & Cutout (Chameleon with Yellow Steel Tape) -->
  <g transform="translate(56, 326) scale(0.92)" stroke-linejoin="round" stroke-linecap="round">
    <!-- Spiral tail -->
    <circle cx="34" cy="112" r="28" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
    <circle cx="34" cy="112" r="16" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.4"/>
    <!-- Body -->
    <path d="M 46 126 C 48 68, 102 58, 138 92 L 138 134 L 54 134 Z" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
    <circle cx="94" cy="106" r="20" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.4"/>
    <rect x="86" y="92" width="16" height="26" rx="4" fill="${P.ink}"/>
    <!-- Head & turret eye -->
    <polygon points="124,90 156,66 186,98 172,128 124,128" fill="${P.ochre}" stroke="${P.ink}" stroke-width="3"/>
    <circle cx="154" cy="96" r="12" fill="${P.cream}" stroke="${P.ink}" stroke-width="2.5"/>
    <circle cx="156" cy="96" r="5" fill="${P.ink}"/>
    <!-- Uncoiling 1-5 tape tongue -->
    <rect x="170" y="106" width="66" height="14" fill="${P.ochreLight}" stroke="${P.ink}" stroke-width="2.4"/>
    <rect x="234" y="104" width="7" height="20" fill="${P.putty}" stroke="${P.ink}" stroke-width="2.2"/>
    <!-- Feet -->
    <rect x="64" y="132" width="16" height="20" rx="4" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.6"/>
    <rect x="114" y="132" width="16" height="20" rx="4" fill="${P.ochreDark}" stroke="${P.ink}" stroke-width="2.6"/>
  </g>

  <!-- RIGHT RIVAL: Clackstack Domino Golem Cutout -->
  <g transform="translate(274, 290) scale(0.92)" stroke-linejoin="round" stroke-linecap="round">
    <!-- Head -->
    <rect x="52" y="18" width="56" height="52" rx="9" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="3"/>
    <circle cx="70" cy="40" r="4.5" fill="${P.ink}"/>
    <circle cx="90" cy="40" r="4.5" fill="${P.ink}"/>
    <line x1="66" y1="54" x2="94" y2="54" stroke="${P.ink}" stroke-width="3"/>
    <!-- Torso -->
    <rect x="38" y="72" width="84" height="72" rx="10" fill="${P.cream}" stroke="${P.ink}" stroke-width="3.2"/>
    <line x1="38" y1="108" x2="122" y2="108" stroke="${P.ink}" stroke-width="2.8"/>
    ${dominoPips(80, 90, 20, 4, 4.0, P.ink, 8)}
    ${dominoPips(80, 126, 22, 6, 4.0, P.ink, 8, true)}
    <!-- Arms -->
    <rect x="6" y="76" width="28" height="66" rx="8" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="2.8"/>
    <rect x="126" y="76" width="28" height="66" rx="8" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="2.8"/>
    <!-- Legs -->
    <rect x="44" y="146" width="30" height="44" rx="7" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="2.8"/>
    <rect x="86" y="146" width="30" height="44" rx="7" fill="${P.bakelite}" stroke="${P.ink}" stroke-width="2.8"/>
  </g>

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
// ============================================================================

const SAMPLE_RATE = 48000;

/** Deterministic PRNG (Mulberry32) so synthesized foley is reproducible across builds. */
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

/** Encode Float32Array samples (interleaved for stereo) into a 16-bit PCM WAV Buffer. */
function encodeWav(samples, channels = 1, sampleRate = SAMPLE_RATE) {
  const numFrames = Math.floor(samples.length / channels);
  const dataBytes = numFrames * channels * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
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

/** Normalize peak amplitude cleanly without clipping. */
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

/** Simple biquad bandpass filter for tactile paper/wood acoustic shaping. */
function biquadBandpass(input, freq, q) {
  const out = new Float32Array(input.length);
  const w0 = (2 * Math.PI * freq) / SAMPLE_RATE;
  const alpha = Math.sin(w0) / (2 * q);
  const cosw = Math.cos(w0);
  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * cosw;
  const a2 = 1 - alpha;

  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    out[i] = y0;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = y0;
  }
  return out;
}

/** Generate all 10 mono tactile toy-box SFX Float32Arrays. */
function synthesizeSfxMap() {
  const sfx = {};

  // 1. cardstock_fold: crisp filtered paper fold swoosh + decisive crease snap
  {
    const dur = 0.26;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(101);
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const noise = rand() * 2 - 1;
      const env1 = Math.exp(-t * 14) * Math.min(1, t * 400);
      const creaseSnap = t >= 0.065 ? Math.exp(-(t - 0.065) * 65) : 0;
      raw[i] = noise * (env1 * 0.5 + creaseSnap * 1.1);
    }
    const mid = biquadBandpass(raw, 1850, 1.3);
    const hi = biquadBandpass(raw, 4400, 1.8);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const thump = t >= 0.065 ? Math.sin(2 * Math.PI * 240 * (t - 0.065)) * Math.exp(-(t - 0.065) * 55) * 0.35 : 0;
      out[i] = mid[i] * 0.8 + hi[i] * 0.6 + thump;
    }
    sfx.cardstock_fold = normalizePeak(out, 0.86);
  }

  // 2. paper_flip: swift Paper Mario 140ms cardstock flip flick
  {
    const dur = 0.16;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(202);
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.sin(Math.min(1, t / dur) * Math.PI) * Math.exp(-t * 10);
      raw[i] = (rand() * 2 - 1) * env;
    }
    const bp = biquadBandpass(raw, 2600, 1.6);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const flick = Math.sin(2 * Math.PI * (520 + t * 1400) * t) * Math.exp(-t * 45) * 0.28;
      out[i] = bp[i] * 1.2 + flick;
    }
    sfx.paper_flip = normalizePeak(out, 0.84);
  }

  // 3. block_snap: warm beechwood knock + magnetic click lock
  {
    const dur = 0.15;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(303);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const wood1 = Math.sin(2 * Math.PI * 840 * t) * Math.exp(-t * 48);
      const wood2 = Math.sin(2 * Math.PI * 1960 * t) * Math.exp(-t * 78) * 0.55;
      const magThud = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 42) * 0.5;
      const click = (rand() * 2 - 1) * Math.exp(-t * 240) * 0.4;
      out[i] = wood1 + wood2 + magThud + click;
    }
    sfx.block_snap = normalizePeak(out, 0.88);
  }

  // 4. domino_clack: bright crisp bakelite double-clack
  {
    const dur = 0.2;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(404);
    const out = new Float32Array(n);
    const addClack = (startT, amp, pitchScale) => {
      const s = Math.floor(startT * SAMPLE_RATE);
      for (let i = s; i < n; i++) {
        const dt = (i - s) / SAMPLE_RATE;
        const m1 = Math.sin(2 * Math.PI * 2480 * pitchScale * dt) * Math.exp(-dt * 72);
        const m2 = Math.sin(2 * Math.PI * 3920 * pitchScale * dt) * Math.exp(-dt * 95) * 0.65;
        const m3 = Math.sin(2 * Math.PI * 5850 * pitchScale * dt) * Math.exp(-dt * 120) * 0.35;
        const imp = (rand() * 2 - 1) * Math.exp(-dt * 280) * 0.35;
        out[i] += (m1 + m2 + m3 + imp) * amp;
      }
    };
    addClack(0.0, 1.0, 1.0);
    addClack(0.048, 0.72, 1.08);
    sfx.domino_clack = normalizePeak(out, 0.88);
  }

  // 5. split_flap_tick: vintage airport mechanical plastic flap slap
  {
    const dur = 0.11;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(505);
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      raw[i] = (rand() * 2 - 1) * Math.exp(-t * 140);
    }
    const plastic = biquadBandpass(raw, 3100, 2.2);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const body = Math.sin(2 * Math.PI * 680 * t) * Math.exp(-t * 90) * 0.45;
      const slap = t > 0.022 ? Math.sin(2 * Math.PI * 1420 * (t - 0.022)) * Math.exp(-(t - 0.022) * 110) * 0.55 : 0;
      out[i] = plastic[i] * 1.1 + body + slap;
    }
    sfx.split_flap_tick = normalizePeak(out, 0.85);
  }

  // 6. tape_zip: spring-steel carpenter tape-measure retract zip + metallic hook clink
  {
    const dur = 0.34;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(606);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      // Accelerating metallic ratchet ticks during zip
      const phase = t < 0.25 ? t * (55 + t * 240) : 0;
      const tooth = t < 0.25 ? Math.pow(Math.max(0, Math.sin(2 * Math.PI * phase)), 8) : 0;
      const steel = (rand() * 2 - 1) * (0.18 + tooth * 0.85) * (t < 0.25 ? 1 : 0);
      // Final hook clink at t=0.25
      let clink = 0;
      if (t >= 0.25) {
        const dt = t - 0.25;
        clink =
          (Math.sin(2 * Math.PI * 3420 * dt) * 0.6 +
            Math.sin(2 * Math.PI * 5180 * dt) * 0.45 +
            Math.sin(2 * Math.PI * 1240 * dt) * 0.35) *
          Math.exp(-dt * 42);
      }
      out[i] = steel * 0.75 + clink;
    }
    const shaped = biquadBandpass(out, 3600, 0.9);
    for (let i = 0; i < n; i++) out[i] = out[i] * 0.55 + shaped[i] * 0.7;
    sfx.tape_zip = normalizePeak(out, 0.86);
  }

  // 7. bullseye_chime: bright felt-marimba + OP-1 major-9th triad chime (C5-E5-G5-B5)
  {
    const dur = 0.52;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    const notes = [
      { f: 523.25, t0: 0.0, amp: 0.7 },
      { f: 659.25, t0: 0.045, amp: 0.75 },
      { f: 783.99, t0: 0.09, amp: 0.8 },
      { f: 1046.5, t0: 0.135, amp: 0.9 },
    ];
    for (const note of notes) {
      const s = Math.floor(note.t0 * SAMPLE_RATE);
      for (let i = s; i < n; i++) {
        const dt = (i - s) / SAMPLE_RATE;
        const env = Math.min(1, dt * 320) * Math.exp(-dt * 7.8);
        const h1 = Math.sin(2 * Math.PI * note.f * dt);
        const h4 = Math.sin(2 * Math.PI * note.f * 4 * dt) * Math.exp(-dt * 28) * 0.22; // marimba bar 4th harmonic
        out[i] += (h1 + h4) * env * note.amp;
      }
    }
    sfx.bullseye_chime = normalizePeak(out, 0.86);
  }

  // 8. exact_zero_stamp: heavy archival rubber stamp thud + brass register bell flourish
  {
    const dur = 0.58;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(808);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      // Ink stamp mechanical thud
      const thud = Math.sin(2 * Math.PI * (145 - Math.min(t, 0.06) * 800) * t) * Math.exp(-t * 32) * 0.95;
      const paperHit = (rand() * 2 - 1) * Math.exp(-t * 140) * 0.45;
      // Triumphant brass bell & harmonic ping after stamp lands
      let bell = 0;
      if (t >= 0.075) {
        const dt = t - 0.075;
        bell += (Math.sin(2 * Math.PI * 1046.5 * dt) + 0.35 * Math.sin(2 * Math.PI * 2093 * dt)) * Math.exp(-dt * 6.5) * 0.65;
      }
      if (t >= 0.15) {
        const dt = t - 0.15;
        bell += Math.sin(2 * Math.PI * 1567.98 * dt) * Math.exp(-dt * 7.2) * 0.6;
      }
      out[i] = thud + paperHit + bell;
    }
    sfx.exact_zero_stamp = normalizePeak(out, 0.88);
  }

  // 9. gachapon_crank: rotary plastic ratchet clicks + capsule drop bounce
  {
    const dur = 0.46;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(909);
    const out = new Float32Array(n);
    const clickTimes = [0.0, 0.075, 0.15, 0.225];
    for (const ct of clickTimes) {
      const s = Math.floor(ct * SAMPLE_RATE);
      for (let i = s; i < Math.min(n, s + 2400); i++) {
        const dt = (i - s) / SAMPLE_RATE;
        out[i] += (Math.sin(2 * Math.PI * 1680 * dt) * 0.6 + (rand() * 2 - 1) * 0.4) * Math.exp(-dt * 110);
      }
    }
    // Hollow acrylic capsule drop & bounce at 0.30s & 0.38s
    for (const [bt, amp] of [[0.30, 0.9], [0.38, 0.45]]) {
      const s = Math.floor(bt * SAMPLE_RATE);
      for (let i = s; i < n; i++) {
        const dt = (i - s) / SAMPLE_RATE;
        out[i] +=
          (Math.sin(2 * Math.PI * 520 * dt) * 0.65 + Math.sin(2 * Math.PI * 1180 * dt) * 0.45) *
          Math.exp(-dt * 38) *
          amp;
      }
    }
    sfx.gachapon_crank = normalizePeak(out, 0.86);
  }

  // 10. latch_lock: crisp brass bolt snap + resonant lock ping
  {
    const dur = 0.24;
    const n = Math.floor(SAMPLE_RATE * dur);
    const rand = mulberry32(1010);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const bolt = (Math.sin(2 * Math.PI * 420 * t) + (rand() * 2 - 1) * 0.5) * Math.exp(-t * 95) * 0.7;
      let ping = 0;
      if (t >= 0.032) {
        const dt = t - 0.032;
        ping =
          (Math.sin(2 * Math.PI * 880 * dt) * 0.75 + Math.sin(2 * Math.PI * 1760 * dt) * 0.35) *
          Math.exp(-dt * 14);
      }
      out[i] = bolt + ping;
    }
    sfx.latch_lock = normalizePeak(out, 0.86);
  }

  return sfx;
}

/**
 * Synthesize a pleasant 16.0-second seamlessly looping Stereo Felt-Marimba + Kalimba
 * + OP-1 Pocket-Synth arpeggio in C Major Pentatonic (120 BPM, 8 bars of 4/4).
 * All decay tails wrap cleanly modulo totalFrames for a click-free loop seam!
 */
function synthesizeZone1MarimbaLoop() {
  const bpm = 120;
  const beats = 32; // 8 bars * 4 beats = 16.0 seconds exact
  const durSec = (beats * 60) / bpm;
  const totalFrames = Math.round(durSec * SAMPLE_RATE);
  const left = new Float32Array(totalFrames);
  const right = new Float32Array(totalFrames);

  const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  /** Add a wrapped acoustic note into stereo buffers with pan (-1..+1). */
  function addNote(startBeat, midi, amp, decayRate, timbre, pan) {
    const hz = midiToHz(midi);
    const startFrame = Math.round(((startBeat * 60) / bpm) * SAMPLE_RATE);
    const len = Math.min(totalFrames, Math.round(SAMPLE_RATE * 1.4));
    const panL = Math.cos(((pan + 1) * Math.PI) / 4);
    const panR = Math.sin(((pan + 1) * Math.PI) / 4);

    for (let i = 0; i < len; i++) {
      const dt = i / SAMPLE_RATE;
      const attack = Math.min(1, dt * (timbre === 'synth' ? 90 : 340));
      const env = attack * Math.exp(-dt * decayRate);
      if (env < 0.0005) break;

      let sample = 0;
      if (timbre === 'marimba') {
        sample =
          Math.sin(2 * Math.PI * hz * dt) * 0.85 +
          Math.sin(2 * Math.PI * hz * 4 * dt) * Math.exp(-dt * 24) * 0.16;
      } else if (timbre === 'kalimba') {
        sample =
          Math.sin(2 * Math.PI * hz * dt) * 0.78 +
          Math.sin(2 * Math.PI * hz * 2.92 * dt) * Math.exp(-dt * 20) * 0.22;
      } else if (timbre === 'bass') {
        sample =
          Math.sin(2 * Math.PI * hz * dt) * 0.85 +
          Math.sin(2 * Math.PI * hz * 2 * dt) * 0.15;
      } else {
        // Warm OP-1 pocket-synth sine/triangle blend
        const phase = (hz * dt) % 1;
        const tri = 4 * Math.abs(phase - 0.5) - 1;
        sample = Math.sin(2 * Math.PI * hz * dt) * 0.65 + tri * 0.35;
      }

      const idx = (startFrame + i) % totalFrames;
      left[idx] += sample * env * amp * panL;
      right[idx] += sample * env * amp * panR;
    }
  }

  /** Soft wooden block pulse tick. */
  function addWoodTick(startBeat, amp, freq, pan) {
    const startFrame = Math.round(((startBeat * 60) / bpm) * SAMPLE_RATE);
    const len = Math.round(SAMPLE_RATE * 0.07);
    const panL = Math.cos(((pan + 1) * Math.PI) / 4);
    const panR = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < len; i++) {
      const dt = i / SAMPLE_RATE;
      const v = Math.sin(2 * Math.PI * freq * dt) * Math.exp(-dt * 72) * amp;
      const idx = (startFrame + i) % totalFrames;
      left[idx] += v * panL;
      right[idx] += v * panR;
    }
  }

  // 8-Bar Chord Progression: Cmaj7 - Am7 - Fmaj7 - G6 (twice with playful melody variation)
  const chords = [
    { bass: 48, notes: [60, 64, 67, 71] }, // Bar 1: Cmaj7
    { bass: 45, notes: [57, 60, 64, 67] }, // Bar 2: Am7
    { bass: 41, notes: [53, 57, 60, 64] }, // Bar 3: Fmaj7
    { bass: 43, notes: [55, 59, 62, 67] }, // Bar 4: G6
    { bass: 48, notes: [60, 64, 67, 72] }, // Bar 5: Cadd9
    { bass: 45, notes: [57, 60, 64, 69] }, // Bar 6: Am
    { bass: 41, notes: [53, 57, 60, 64] }, // Bar 7: Fmaj7
    { bass: 43, notes: [55, 62, 64, 67] }, // Bar 8: G6sus
  ];

  // Cheerful C-major pentatonic felt-marimba lead motif across 8 bars
  const melody = [
    [0, 72], [1, 76], [2, 79], [3, 76],
    [4, 72], [5.5, 74], [6.5, 76], [7.5, 72],
    [8, 69], [9, 72], [10, 76], [11, 74],
    [12, 74], [13.5, 76], [14.5, 79], [15.5, 76],
    [16, 72], [17, 79], [18, 81], [19, 79],
    [20, 76], [21.5, 74], [22.5, 72], [23.5, 74],
    [24, 69], [25, 72], [26, 74], [27, 76],
    [28, 79], [29.5, 76], [30.5, 74], [31.5, 72],
  ];

  for (let bar = 0; bar < 8; bar++) {
    const ch = chords[bar];
    const b0 = bar * 4;

    // Warm marimba bass root on beats 1 and 3
    addNote(b0 + 0, ch.bass, 0.34, 3.2, 'bass', 0.0);
    addNote(b0 + 2, ch.bass + 7, 0.22, 4.0, 'bass', -0.1);

    // Gentle OP-1 pocket-synth eighth-note arpeggio
    for (let step = 0; step < 8; step++) {
      const midi = ch.notes[step % ch.notes.length];
      addNote(b0 + step * 0.5, midi, 0.13, 6.2, 'synth', step % 2 === 0 ? -0.35 : 0.35);
    }

    // Thumb kalimba syncopated sparkles
    addNote(b0 + 0.5, ch.notes[2] + 12, 0.14, 7.5, 'kalimba', 0.45);
    addNote(b0 + 2.5, ch.notes[1] + 12, 0.14, 7.5, 'kalimba', -0.45);

    // Tactile toy-box wooden block rim-ticks
    addWoodTick(b0 + 1, 0.12, 1120, -0.25);
    addWoodTick(b0 + 3, 0.14, 1380, 0.25);
    addWoodTick(b0 + 3.5, 0.08, 1620, 0.15);
  }

  for (const [beat, midi] of melody) {
    addNote(beat, midi, 0.28, 4.8, 'marimba', -0.12);
  }

  // Interleave stereo and peak-normalize cleanly
  const stereo = new Float32Array(totalFrames * 2);
  for (let i = 0; i < totalFrames; i++) {
    stereo[i * 2] = left[i];
    stereo[i * 2 + 1] = right[i];
  }
  return { samples: normalizePeak(stereo, 0.78), durationSec: durSec };
}

/** Encode WAV buffer -> Opus .ogg via ffmpeg, with strict size & loudness targets. */
async function encodeOpusWithFfmpeg(wavBuffer, outPath, { channels, bitrate, lufsTarget }) {
  const tmpWav = path.join(os.tmpdir(), `tenfold_${crypto.randomUUID()}.wav`);
  await fs.writeFile(tmpWav, wavBuffer);
  try {
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel', 'error',
      '-i', tmpWav,
      '-af', `loudnorm=I=${lufsTarget}:TP=-1.5:LRA=7`,
      '-ar', '48000',
      '-ac', String(channels),
      '-c:a', 'libopus',
      '-b:a', bitrate,
      '-vbr', 'on',
      '-application', 'audio',
      outPath,
    ];
    await execFileAsync('ffmpeg', args);
  } finally {
    await fs.unlink(tmpWav).catch(() => {});
  }
}

/** Convert an SVG string to crisp WebP (< maxBytes) using sharp. */
async function renderSvgToWebp(svgString, outPath, { width, height, maxBytes }) {
  const input = Buffer.from(svgString, 'utf8');

  // Prefer lossless WebP for razor-sharp 2px technical pen outlines!
  let buf = await sharp(input, { density: 72 })
    .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ lossless: true, effort: 6 })
    .toBuffer();

  if (buf.length > maxBytes) {
    // Fallback to near-lossless / high-quality WebP if ever over budget
    buf = await sharp(input, { density: 72 })
      .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 88, alphaQuality: 100, effort: 6 })
      .toBuffer();
  }

  await fs.writeFile(outPath, buf);
  return buf.length;
}

async function main() {
  await Promise.all([
    fs.mkdir(OUT_FIGURAS_DIR, { recursive: true }),
    fs.mkdir(OUT_AUDIO_DIR, { recursive: true }),
    fs.mkdir(RAW_SVG_DIR, { recursive: true }),
    fs.mkdir(AUDIO_LEDGER_DIR, { recursive: true }),
  ]);

  console.log('=== TENFOLD Asset Builder: 15 Bauhaus Pop-Up Figuras ===');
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

  console.log('\n=== TENFOLD Cover Card (480x720) ===');
  const coverSvg = buildCoverSvg();
  await fs.writeFile(path.join(RAW_SVG_DIR, 'cover_2x3.svg'), coverSvg, 'utf8');
  const coverBytes = await renderSvgToWebp(coverSvg, path.join(OUT_ASSETS_DIR, 'cover_2x3.webp'), {
    width: 480,
    height: 720,
    maxBytes: 45 * 1024,
  });
  console.log(`  [OK] cover_2x3.webp -> ${(coverBytes / 1024).toFixed(1)} KB`);

  console.log('\n=== TENFOLD Acoustic Toy-Box & OP-1 Opus Audio ===');
  const ledgerEntries = [];
  const sfxMap = synthesizeSfxMap();

  for (const [id, samples] of Object.entries(sfxMap)) {
    const outPath = path.join(OUT_AUDIO_DIR, `${id}.ogg`);
    const wav = encodeWav(samples, 1, SAMPLE_RATE);
    await encodeOpusWithFfmpeg(wav, outPath, {
      channels: 1,
      bitrate: '24k',
      lufsTarget: -18,
    });
    const fileBuf = await fs.readFile(outPath);
    const bytes = fileBuf.length;
    const sha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');
    const durationSec = Number((samples.length / SAMPLE_RATE).toFixed(3));
    ledgerEntries.push({
      id,
      file: `public/assets/audio/${id}.ogg`,
      kind: 'sfx',
      codec: 'libopus',
      sampleRateHz: 48000,
      channels: 1,
      targetLufs: -18,
      durationSec,
      bytes,
      sha256,
    });
    console.log(`  [${bytes <= 8 * 1024 ? 'OK' : 'WARN'}] ${id.padEnd(18)} -> ${(bytes / 1024).toFixed(2)} KB (${durationSec}s mono)`);
    if (bytes > 8 * 1024) {
      throw new Error(`SFX ${id}.ogg exceeded 8 KB budget (${bytes} bytes)`);
    }
  }

  // Stereo 16-second seamless felt-marimba + kalimba + OP-1 synth loop
  {
    const id = 'zone1_marimba_loop';
    const outPath = path.join(OUT_AUDIO_DIR, `${id}.ogg`);
    const { samples, durationSec } = synthesizeZone1MarimbaLoop();
    const wav = encodeWav(samples, 2, SAMPLE_RATE);
    await encodeOpusWithFfmpeg(wav, outPath, {
      channels: 2,
      bitrate: '56k',
      lufsTarget: -19,
    });
    const fileBuf = await fs.readFile(outPath);
    const bytes = fileBuf.length;
    const sha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');
    ledgerEntries.push({
      id,
      file: `public/assets/audio/${id}.ogg`,
      kind: 'bgm_loop',
      codec: 'libopus',
      sampleRateHz: 48000,
      channels: 2,
      targetLufs: -19,
      durationSec,
      seamlessLoop: true,
      bytes,
      sha256,
    });
    console.log(`  [${bytes <= 140 * 1024 ? 'OK' : 'WARN'}] ${id.padEnd(18)} -> ${(bytes / 1024).toFixed(1)} KB (${durationSec}s stereo loop)`);
    if (bytes > 140 * 1024) {
      throw new Error(`BGM ${id}.ogg exceeded 140 KB budget (${bytes} bytes)`);
    }
  }

  const ledger = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    generator: 'scripts/build-fallback-cutouts.mjs',
    totalFiles: ledgerEntries.length,
    totalBytes: ledgerEntries.reduce((acc, e) => acc + e.bytes, 0),
    entries: ledgerEntries,
  };
  await fs.writeFile(
    path.join(AUDIO_LEDGER_DIR, 'opus-ledger.json'),
    JSON.stringify(ledger, null, 2) + '\n',
    'utf8'
  );

  console.log(`\nDone! 15 Figuras (${(totalFiguraBytes / 1024).toFixed(1)} KB), cover (${(coverBytes / 1024).toFixed(1)} KB), ${ledgerEntries.length} Opus audio files (${(ledger.totalBytes / 1024).toFixed(1)} KB).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
