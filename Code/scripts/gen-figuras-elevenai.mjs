#!/usr/bin/env node
/**
 * TENFOLD — Milestone 2 ElevenLabs (ElevenAI) Vector-Cutout Figura Pipeline
 *
 * Production CLI for generating Bauhaus Pop-Up x Risograph 2D hinged paper-cutout
 * Figura atlases via ElevenLabs image generation API, removing chroma-key backdrops
 * with edge despill, packing cleanly into 512x512 WebP (< 35 KB), and updating
 * CutoutRigManifest JSON files.
 *
 * Usage:
 *   node scripts/gen-figuras-elevenai.mjs --dry-run
 *   node scripts/gen-figuras-elevenai.mjs --id cranefold --dry-run
 *   ELEVENLABS_API_KEY=... node scripts/gen-figuras-elevenai.mjs --id tapelash
 *   ELEVENLABS_API_KEY=... node scripts/gen-figuras-elevenai.mjs --all
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CODE_DIR = path.resolve(__dirname, '..');
const DEFAULT_OUT_DIR = path.join(CODE_DIR, 'public', 'assets', 'figuras');

const ELEVENLABS_IMAGE_ENDPOINT =
  process.env.ELEVENLABS_IMAGE_ENDPOINT || 'https://api.elevenlabs.io/v1/images/generate';

const STYLE_ANCHOR =
  'Bauhaus pop-up papercraft meets risograph print illustration, ZERO pixel art, clean bold 2px #1B1B1B technical-pen ink outlines, flat risograph cardstock & stained beechwood texture, warm natural colors (#FF5A1F, #2563EB, #E5A93C, #D14124, #FAF7F0, #E3C598), crisp orthographic side-profile facing right, separated into 5 clean hinged cutout parts (torso, head, wing/tail flap, fore-limb, brass eyelet) arranged cleanly with wide margins on a completely flat solid #00FF00 chroma-key green background, no drop shadow, no gradients on background';

const FIGURA_PROMPTS = [
  { id: 'flapkit', name: 'Flapkit', family: 'ORIGAMI', subject: 'two-fold scarlet and archival ivory folded cardstock origami fox with visible 1/2 dashed crease lines and bushy paper tail' },
  { id: 'boatlet', name: 'Boatlet', family: 'ORIGAMI', subject: 'folded newspaper origami river skiff with twin triangular sails, cobalt waterline stripe, and clear 2 | 4 even markers' },
  { id: 'cranefold', name: 'Cranefold', family: 'ORIGAMI', subject: 'scarlet folded cardstock origami dragon with ivory inner wing planes etched with crisp 1/2 and 1/4 FOLD crease lines' },
  { id: 'triling', name: 'Triling', family: 'TANGRAM', subject: 'three-sided stained beechwood and signal-orange right-triangle sprinter with etched 90-degree square angle mark and numeral 3' },
  { id: 'trigonix', name: 'Trigonix', family: 'TANGRAM', subject: 'seven-piece stained wood tangram stag in cobalt, signal orange, forest green, and beechwood displaying 45, 90, and 135 degree joints' },
  { id: 'decastag', name: 'Decastag', family: 'TANGRAM', subject: 'regal ten-antler wooden tangram boss stag crowned with a gleaming golden 2x5 Ten-Frame antler rack holding 10 countable pips' },
  { id: 'pipcub', name: 'Pipcub', family: 'DOMINO', subject: 'cream-and-ebony bakelite tumbling domino pup with clearly countable 2 and 3 pips totaling 5 and floppy ebony domino ears' },
  { id: 'snakeeyes', name: 'Snakeeyes', family: 'DOMINO', subject: 'slender forest-green and pure-cream bakelite domino tile viper showing twin 1|1 pips and a crimson forked cardstock tongue' },
  { id: 'clackstack', name: 'Clackstack', family: 'DOMINO', subject: 'articulated cream bakelite domino-tile golem with countable 4|6 chest pips totaling 10 and heavy domino limbs' },
  { id: 'tapelash', name: 'Tapelash', family: 'METROLOG', subject: 'mustard-yellow steel carpenter tape-measure chameleon with coiled spiral tail, black belt-clip flank, and uncoiling 1-5 inch numbered steel tongue' },
  { id: 'metrowl', name: 'Metrowl', family: 'METROLOG', subject: 'beechwood and brass clockwork owl with semicircular 180-degree protractor wings, exposed gears, and brass pendulum core' },
  { id: 'unitmite', name: 'Unit-Mite', family: 'TEN-BLOCK', subject: 'cheerful single isometric beechwood Base-10 unit cube laser-etched with bold numeral 1, friendly visor eyes, and tiny wooden feet' },
  { id: 'fivebar', name: 'Fivebar', family: 'TEN-BLOCK', subject: 'five-segment mint-green Cuisenaire rod caterpillar with cubes numbered 1 through 5, joyful front eyes, and wooden peg feet' },
  { id: 'ninebridge', name: 'Ninebridge', family: 'TEN-BLOCK', subject: 'nine-cube scarlet and beechwood arch hound numbered 1 through 9 with a dashed +1 ghost socket atop its arch' },
  { id: 'rodtower10', name: 'Rodtower-10', family: 'TEN-BLOCK', subject: 'ten-unit stacked rainbow Cuisenaire modular ten-rod sentinel numbered 1 through 10 with gleaming brass crown and magnetic side bracket' },
];

const STANDARD_PARTS = [
  { id: 'wing_flap', sx: 16, sy: 264, sw: 224, sh: 232, pivotX: 140, pivotY: 120, attachX: 88, attachY: 144, zIndex: 1, swingDeg: 10, phaseOffset: 0.4 },
  { id: 'base_torso', sx: 16, sy: 16, sw: 224, sh: 224, pivotX: 112, pivotY: 112, attachX: 140, attachY: 158, zIndex: 2, swingDeg: 2, phaseOffset: 0 },
  { id: 'fore_limb', sx: 264, sy: 264, sw: 176, sh: 232, pivotX: 48, pivotY: 36, attachX: 166, attachY: 196, zIndex: 3, swingDeg: 11, phaseOffset: 1.55 },
  { id: 'head_dial', sx: 264, sy: 16, sw: 232, sh: 224, pivotX: 60, pivotY: 132, attachX: 174, attachY: 132, zIndex: 4, swingDeg: 6, phaseOffset: 0.9 },
  { id: 'brass_eyelet', sx: 452, sy: 264, sw: 48, sh: 48, pivotX: 24, pivotY: 24, attachX: 140, attachY: 158, zIndex: 5, swingDeg: 0, phaseOffset: 0 },
];

function parseArgs(argv) {
  const opts = { dryRun: false, all: false, id: null, outDir: DEFAULT_OUT_DIR, chroma: '#00FF00' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--all') opts.all = true;
    else if (arg === '--id' && argv[i + 1]) opts.id = argv[++i];
    else if (arg === '--out' && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
    else if (arg === '--chroma' && argv[i + 1]) opts.chroma = argv[++i];
  }
  if (!opts.id && !opts.all) opts.all = true;
  return opts;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Remove solid chroma-key backdrop (#00FF00 or #FF00FF) with soft feathered alpha
 * and green/magenta spill suppression on semi-transparent outline edges.
 */
async function removeChromaKeyAndPackWebp(imageBuffer, chromaHex, maxBytes = 34 * 1024) {
  const [kr, kg, kb] = hexToRgb(chromaHex);
  const { data, info } = await sharp(imageBuffer)
    .ensureAlpha()
    .resize(512, 512, { fit: 'contain', background: { r: kr, g: kg, b: kb, alpha: 1 } })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const out = Buffer.from(data);
  const keyTolLow = 68;
  const keyTolHigh = 132;
  const isGreenKey = kg > kr && kg > kb;

  for (let i = 0; i < out.length; i += 4) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    const dist = Math.hypot(r - kr, g - kg, b - kb);

    if (dist <= keyTolLow) {
      out[i + 3] = 0;
    } else if (dist < keyTolHigh) {
      const alphaRatio = (dist - keyTolLow) / (keyTolHigh - keyTolLow);
      out[i + 3] = Math.round(out[i + 3] * alphaRatio);
      // Despill chroma fringe on anti-aliased edge pixels
      if (isGreenKey) {
        out[i + 1] = Math.min(g, Math.round((r + b) * 0.52));
      } else {
        const avg = Math.round(g);
        out[i] = Math.min(r, avg + 24);
        out[i + 2] = Math.min(b, avg + 24);
      }
    }
  }

  let quality = 90;
  let webp = await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } })
    .webp({ quality, alphaQuality: 100, effort: 6 })
    .toBuffer();

  while (webp.length > maxBytes && quality > 50) {
    quality -= 8;
    webp = await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } })
      .webp({ quality, alphaQuality: 95, effort: 6 })
      .toBuffer();
  }
  return webp;
}

async function generateFiguraImage(entry, apiKey, chromaHex) {
  const prompt = `${entry.subject}. ${STYLE_ANCHOR.replace('#00FF00', chromaHex)}`;
  const payload = {
    prompt,
    aspect_ratio: '1:1',
    num_images: 1,
    output_format: 'png',
  };

  const res = await fetch(ELEVENLABS_IMAGE_ENDPOINT, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`ElevenLabs image API error (${res.status}) for ${entry.id}: ${text}`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await res.json();
    const b64 = json.images?.[0]?.base64 || json.data?.[0]?.b64_json;
    if (!b64) throw new Error(`Unexpected JSON image payload for ${entry.id}`);
    return Buffer.from(b64, 'base64');
  }
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const targets = opts.id
    ? FIGURA_PROMPTS.filter((f) => f.id === opts.id)
    : FIGURA_PROMPTS;

  if (targets.length === 0) {
    throw new Error(`Unknown Figura id "${opts.id}". Valid IDs: ${FIGURA_PROMPTS.map((f) => f.id).join(', ')}`);
  }

  const apiKey = process.env.ELEVENLABS_API_KEY || '';
  if (!opts.dryRun && !apiKey) {
    console.error('Error: ELEVENLABS_API_KEY environment variable is required (or pass --dry-run).');
    process.exit(1);
  }

  console.log(`=== TENFOLD ElevenAI Figura Cutout Pipeline (${opts.dryRun ? 'DRY-RUN' : 'LIVE'}) ===`);
  console.log(`Targets: ${targets.length} | Chroma: ${opts.chroma} | Output: ${opts.outDir}`);

  if (!opts.dryRun) {
    await fs.mkdir(opts.outDir, { recursive: true });
  }

  for (const entry of targets) {
    const webpPath = path.join(opts.outDir, `${entry.id}.webp`);
    const jsonPath = path.join(opts.outDir, `${entry.id}.json`);
    const promptPreview = `${entry.subject}. ${STYLE_ANCHOR.replace('#00FF00', opts.chroma)}`;

    if (opts.dryRun) {
      console.log(`  [DRY-RUN] ${entry.id.padEnd(12)} (${entry.family.padEnd(9)}) -> ${path.relative(CODE_DIR, webpPath)}`);
      console.log(`            prompt: ${promptPreview.slice(0, 118)}...`);
      continue;
    }

    const rawPng = await generateFiguraImage(entry, apiKey, opts.chroma);
    const webpBuf = await removeChromaKeyAndPackWebp(rawPng, opts.chroma, 34 * 1024);
    await fs.writeFile(webpPath, webpBuf);

    // Preserve existing hand-tuned CutoutRigManifest if present, otherwise emit standard manifest
    let existingManifest = null;
    try {
      existingManifest = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
    } catch {
      existingManifest = null;
    }

    if (!existingManifest) {
      const manifest = {
        id: entry.id,
        name: entry.name,
        family: entry.family,
        sheetUrl: `./assets/figuras/${entry.id}.webp`,
        sheetWidth: 512,
        sheetHeight: 512,
        logicalWidth: 280,
        logicalHeight: 280,
        groundY: 258,
        parts: STANDARD_PARTS,
      };
      await fs.writeFile(jsonPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    }

    console.log(`  [OK] ${entry.id.padEnd(12)} -> ${(webpBuf.length / 1024).toFixed(1)} KB`);
  }

  console.log(opts.dryRun ? '\nDry-run validation passed cleanly (0 API calls made).' : '\nElevenAI Figura pipeline complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
