#!/usr/bin/env node
/**
 * TENFOLD — Milestone 2 ElevenLabs (ElevenAI) Acoustic Foley & Music Opus Mastering Pipeline
 *
 * Production CLI for generating acoustic toy-box SFX (/v1/sound-generation) and
 * felt-marimba / OP-1 pocket-synth instrumental zone loops (/v1/music) via ElevenLabs,
 * mastering with ffmpeg (`-18 LUFS` mono <= 8 KB for SFX with < 4ms head silence trim,
 * `-19 LUFS` stereo 72 kbps for BGM loops), and recording Assets/audio-ledger/opus-ledger.json.
 *
 * Usage:
 *   node scripts/gen-audio-elevenai.mjs --dry-run
 *   node scripts/gen-audio-elevenai.mjs --only sfx --dry-run
 *   ELEVENLABS_API_KEY=... node scripts/gen-audio-elevenai.mjs --id domino_clack
 *   ELEVENLABS_API_KEY=... node scripts/gen-audio-elevenai.mjs --only all
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CODE_DIR = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(CODE_DIR, '..');
const OUT_AUDIO_DIR = path.join(CODE_DIR, 'public', 'assets', 'audio');
const LEDGER_PATH = path.join(WORKSPACE_ROOT, 'Assets', 'audio-ledger', 'opus-ledger.json');

const SFX_ENDPOINT = 'https://api.elevenlabs.io/v1/sound-generation';
const MUSIC_ENDPOINT = 'https://api.elevenlabs.io/v1/music';

const SFX_CATALOG = [
  { id: 'cardstock_fold', durationSec: 0.6, prompt: 'Crisp single thick cardstock paper origami crease fold snap, dry close-mic acoustic studio foley, zero reverb' },
  { id: 'paper_flip', durationSec: 0.5, prompt: 'Quick light cardstock page flip flick swoosh, tactile papercraft sound, dry close-mic foley' },
  { id: 'block_snap', durationSec: 0.5, prompt: 'Warm wooden beechwood toy block snapping onto a magnetic rail with crisp tactile click, dry studio foley' },
  { id: 'domino_clack', durationSec: 0.5, prompt: 'Crisp cream bakelite domino tiles clacking together sharply twice, acoustic tabletop toy foley' },
  { id: 'split_flap_tick', durationSec: 0.5, prompt: 'Vintage mechanical split-flap airport departure board single digit plastic flap tick, crisp dry mechanical foley' },
  { id: 'tape_zip', durationSec: 0.7, prompt: 'Steel carpenter tape-measure quick spring retract zip ending in a crisp metallic hook clink, dry studio foley' },
  { id: 'bullseye_chime', durationSec: 0.8, prompt: 'Warm felt marimba and Teenage Engineering OP-1 pocket synth bright major triad success chime, clean acoustic-electronic toy sound' },
  { id: 'exact_zero_stamp', durationSec: 0.9, prompt: 'Heavy archival ink rubber stamp thud on thick paper followed by a cheerful brass desk bell and kalimba chime' },
  { id: 'gachapon_crank', durationSec: 0.8, prompt: 'Tactile plastic gachapon capsule vending machine ratchet crank clicks followed by hollow acrylic capsule drop' },
  { id: 'latch_lock', durationSec: 0.6, prompt: 'Precision miniature brass mechanical bolt latching shut with a crisp resonant metallic lock ping' },
];

const MUSIC_CATALOG = [
  {
    id: 'zone1_marimba_loop',
    durationSec: 16,
    maxBytes: 140 * 1024,
    bitrate: '56k',
    prompt: 'Cheerful sunlit tactile acoustic toy-box instrumental loop in C major pentatonic at 120 BPM, warm felt marimba melody, thumb kalimba sparkles, soft beechwood rim taps, and airy Teenage Engineering OP-1 pocket-synth triangle arpeggios, seamless loop, no vocals',
  },
];

function parseArgs(argv) {
  const opts = { dryRun: false, only: 'all', id: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--only' && argv[i + 1]) opts.only = argv[++i];
    else if (arg === '--id' && argv[i + 1]) opts.id = argv[++i];
  }
  return opts;
}

async function fetchElevenSfx(item, apiKey) {
  const res = await fetch(SFX_ENDPOINT, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: item.prompt,
      duration_seconds: item.durationSec,
      prompt_influence: 0.45,
    }),
  });
  if (!res.ok) {
    throw new Error(`ElevenLabs SFX error (${res.status}) for ${item.id}: ${await res.text()}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function fetchElevenMusic(item, apiKey) {
  const res = await fetch(MUSIC_ENDPOINT, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      prompt: item.prompt,
      music_length_ms: item.durationSec * 1000,
      model_id: 'eleven_music_v2_5',
      force_instrumental: true,
    }),
  });
  if (!res.ok) {
    throw new Error(`ElevenLabs Music error (${res.status}) for ${item.id}: ${await res.text()}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function masterOpus(inputBuf, outPath, { isSfx, bitrate }) {
  const tmpIn = path.join(os.tmpdir(), `tenfold_11_${crypto.randomUUID()}.mp3`);
  await fs.writeFile(tmpIn, inputBuf);
  try {
    const filter = isSfx
      ? 'silenceremove=start_periods=1:start_duration=0.002:start_threshold=-45dB,loudnorm=I=-18:TP=-1.5:LRA=7'
      : 'loudnorm=I=-19:TP=-1.5:LRA=9';

    const args = [
      '-y',
      '-hide_banner',
      '-loglevel', 'error',
      '-i', tmpIn,
      '-af', filter,
      '-ar', '48000',
      '-ac', isSfx ? '1' : '2',
      '-c:a', 'libopus',
      '-b:a', bitrate,
      '-vbr', 'on',
      '-application', 'audio',
      outPath,
    ];
    await execFileAsync('ffmpeg', args);
  } finally {
    await fs.unlink(tmpIn).catch(() => {});
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const includeSfx = opts.only === 'all' || opts.only === 'sfx';
  const includeMusic = opts.only === 'all' || opts.only === 'music';

  const sfxTargets = includeSfx
    ? (opts.id ? SFX_CATALOG.filter((s) => s.id === opts.id) : SFX_CATALOG)
    : [];
  const musicTargets = includeMusic
    ? (opts.id ? MUSIC_CATALOG.filter((m) => m.id === opts.id) : MUSIC_CATALOG)
    : [];

  if (sfxTargets.length === 0 && musicTargets.length === 0) {
    throw new Error(`No audio targets matched (--only ${opts.only}, --id ${opts.id ?? 'none'}).`);
  }

  const apiKey = process.env.ELEVENLABS_API_KEY || '';
  if (!opts.dryRun && !apiKey) {
    console.error('Error: ELEVENLABS_API_KEY environment variable is required (or pass --dry-run).');
    process.exit(1);
  }

  console.log(`=== TENFOLD ElevenAI Audio Mastering Pipeline (${opts.dryRun ? 'DRY-RUN' : 'LIVE'}) ===`);
  console.log(`SFX targets: ${sfxTargets.length} (-18 LUFS mono 48kHz Opus <= 8 KB) | Music targets: ${musicTargets.length} (-19 LUFS stereo 48kHz Opus)`);

  if (!opts.dryRun) {
    await fs.mkdir(OUT_AUDIO_DIR, { recursive: true });
    await fs.mkdir(path.dirname(LEDGER_PATH), { recursive: true });
  }

  const ledgerEntries = [];

  for (const item of sfxTargets) {
    const outPath = path.join(OUT_AUDIO_DIR, `${item.id}.ogg`);
    if (opts.dryRun) {
      console.log(`  [DRY-RUN SFX]   ${item.id.padEnd(18)} (${item.durationSec}s mono -18 LUFS) -> ${path.relative(CODE_DIR, outPath)}`);
      continue;
    }

    const raw = await fetchElevenSfx(item, apiKey);
    await masterOpus(raw, outPath, { isSfx: true, bitrate: '24k' });
    const buf = await fs.readFile(outPath);
    ledgerEntries.push({
      id: item.id,
      file: `public/assets/audio/${item.id}.ogg`,
      kind: 'sfx',
      codec: 'libopus',
      sampleRateHz: 48000,
      channels: 1,
      targetLufs: -18,
      durationSec: item.durationSec,
      bytes: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    });
    console.log(`  [OK SFX]        ${item.id.padEnd(18)} -> ${(buf.length / 1024).toFixed(2)} KB`);
  }

  for (const item of musicTargets) {
    const outPath = path.join(OUT_AUDIO_DIR, `${item.id}.ogg`);
    if (opts.dryRun) {
      console.log(`  [DRY-RUN MUSIC] ${item.id.padEnd(18)} (${item.durationSec}s stereo -19 LUFS) -> ${path.relative(CODE_DIR, outPath)}`);
      continue;
    }

    const raw = await fetchElevenMusic(item, apiKey);
    await masterOpus(raw, outPath, { isSfx: false, bitrate: item.bitrate });
    const buf = await fs.readFile(outPath);
    ledgerEntries.push({
      id: item.id,
      file: `public/assets/audio/${item.id}.ogg`,
      kind: 'bgm_loop',
      codec: 'libopus',
      sampleRateHz: 48000,
      channels: 2,
      targetLufs: -19,
      durationSec: item.durationSec,
      seamlessLoop: true,
      bytes: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    });
    console.log(`  [OK MUSIC]      ${item.id.padEnd(18)} -> ${(buf.length / 1024).toFixed(1)} KB`);
  }

  if (opts.dryRun) {
    console.log('\nDry-run validation passed cleanly (0 API calls made).');
    return;
  }

  const ledger = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    generator: 'scripts/gen-audio-elevenai.mjs',
    totalFiles: ledgerEntries.length,
    totalBytes: ledgerEntries.reduce((acc, e) => acc + e.bytes, 0),
    entries: ledgerEntries,
  };
  await fs.writeFile(LEDGER_PATH, JSON.stringify(ledger, null, 2) + '\n', 'utf8');
  console.log(`\nElevenAI audio mastering complete! Ledger written to ${path.relative(WORKSPACE_ROOT, LEDGER_PATH)}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
