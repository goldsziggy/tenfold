#!/usr/bin/env node
/**
 * TENFOLD — Studio-Grade 1280x800 Real-Time Gameplay Video Recorder
 * Plays through Title (Grade 1->3 slider), Unitville Plaza Overworld,
 * Ruler Bridge unfold, Grade 1 OP-TEN Battle + Balance Latch Parry + Capture,
 * Grade 3 [x ARRAY] Battle, 3-Ring Figura Folio & Fusion Lab, and Looseleaf Drafts,
 * then muxes with the mastered Zone 1 felt-marimba Opus soundtrack via ffmpeg.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODE_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(CODE_ROOT, '..');
const QA_DIR = path.join(REPO_ROOT, 'Artifacts', 'qa');
const TMP_VIDEO_DIR = path.join(QA_DIR, '.video-tmp');
const OUT_MP4 = path.join(QA_DIR, 'tenfold_gameplay.mp4');
const BGM_OGG = path.join(CODE_ROOT, 'public', 'assets', 'audio', 'zone1_marimba_loop.ogg');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe')
    : '',
].filter(Boolean);

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find Chrome executable.');
}

function solveLatchPrompt(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  const mulMatch = clean.match(/(\d+)\s*[x×]\s*_\s*=\s*(\d+)/i);
  if (mulMatch) {
    const a = Number(mulMatch[1]);
    const total = Number(mulMatch[2]);
    if (a > 0 && total % a === 0) return total / a;
  }
  const addMatch = clean.match(/(\d+)\s*\+\s*_\s*=\s*(\d+)/);
  if (addMatch) {
    return Number(addMatch[2]) - Number(addMatch[1]);
  }
  const subMatch = clean.match(/(\d+)\s*-\s*_\s*=\s*(\d+)/);
  if (subMatch) {
    return Number(subMatch[1]) - Number(subMatch[2]);
  }
  return 1;
}

function startPreviewServer() {
  const viteBin = path.join(CODE_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', '4179'], {
    cwd: CODE_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for vite preview. Output:\n${output}`));
    }, 15000);

    const onData = (chunk) => {
      const text = chunk.toString();
      output += text;
      const clean = output.replace(/\x1b\[[0-9;]*m/g, '');
      const match = clean.match(/http:\/\/127\.0\.0\.1:\d+\/?/);
      if (match) {
        clearTimeout(timer);
        resolve({ child, url: match[0].replace(/\/?$/, '/') });
      }
    };

    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`vite preview exited early with code ${code}.\n${output}`));
    });
  });
}

async function setRangeValue(page, selector, value) {
  await page.locator(selector).evaluate((el, val) => {
    const input = el;
    input.value = String(val);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function main() {
  fs.mkdirSync(QA_DIR, { recursive: true });
  fs.rmSync(TMP_VIDEO_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });

  const { child: serverProc, url } = await startPreviewServer();
  console.log(`[record-play-video] Preview live at ${url}`);

  let browser = null;
  let recordedWebmPath = null;

  try {
    browser = await chromium.launch({
      executablePath: findChrome(),
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--window-size=1280,800',
        '--force-device-scale-factor=1',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      recordVideo: {
        dir: TMP_VIDEO_DIR,
        size: { width: 1280, height: 800 },
      },
    });

    const page = await context.newPage();
    const videoHandle = page.video();

    // -----------------------------------------------------------------------
    // SCENE 1: Title Screen + Grade 1 -> Grade 3 Difficulty Slider Showcase
    // -----------------------------------------------------------------------
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('#btn-title-start', { state: 'visible' });
    await page.waitForTimeout(1200);

    // Slide smoothly across detents so viewer sees G1 -> G2 -> G3 ([x ARRAY]) -> G1
    for (const g of [1.5, 2, 2.5, 3]) {
      await setRangeValue(page, '#title-grade-slider', g);
      await page.waitForTimeout(480);
    }
    await page.waitForTimeout(650);
    await setRangeValue(page, '#title-grade-slider', 1);
    await page.waitForTimeout(450);

    // Unfold Zone 1: Ten-Frame Table
    await page.click('#btn-title-start');
    await page.waitForSelector('#overworld-bar', { state: 'visible' });
    await page.waitForTimeout(900);

    // -----------------------------------------------------------------------
    // SCENE 2: Overworld Pop-Up Spread Exploration + Ruler Bridge 1 Unfold
    // -----------------------------------------------------------------------
    // Walk Toymaker Kid smoothly around Unitville Plaza (shows flip & movement)
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(700);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(600);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.down('ArrowLeft');
    await page.waitForTimeout(650);
    await page.keyboard.up('ArrowLeft');
    await page.waitForTimeout(450);

    // Open Ruler Bridge 1 Make-10 Lock -> solve 6 + 4 = 10
    await page.click('#btn-ow-bridge');
    await page.waitForSelector('[data-bridge-digit="4"]', { state: 'visible' });
    await page.waitForTimeout(750);
    await page.click('[data-bridge-digit="4"]');
    await page.waitForSelector('#btn-bridge-continue', { state: 'visible' });
    await page.waitForTimeout(850);
    await page.click('#btn-bridge-continue');
    await page.waitForTimeout(800);

    // -----------------------------------------------------------------------
    // SCENE 3: Grade 1 Wild Diorama Battle (OP-TEN Snap + Fire + Balance Latch)
    // -----------------------------------------------------------------------
    await page.click('#btn-ow-wild');
    await page.waitForSelector('#hud-bottom', { state: 'visible' });
    await page.waitForTimeout(1000);

    // Snap 1 safe block (so Pipcub survives Turn 1 and shows Balance Latch parry)
    const firstBlockIdx = await page.evaluate(() => {
      const snap = window.TenfoldAPI.state.getSnapshot();
      const gap = snap.battle.gap;
      const lethal = snap.battle.targetStability + snap.battle.targetArmor;
      const btns = Array.from(document.querySelectorAll('#hud-bottom .tf-snap-block:not([hidden])'));
      const idx = btns.findIndex((b) => {
        const v = Number(b.dataset.value);
        return v !== gap && v < lethal && v >= 2;
      });
      return idx >= 0 ? idx : 0;
    });
    const visibleBlocks = page.locator('#hud-bottom .tf-snap-block:not([hidden])');
    await visibleBlocks.nth(firstBlockIdx).click();
    await page.waitForTimeout(850);

    // Fire equation!
    await page.keyboard.press('Enter');
    await page.waitForSelector('#latch-overlay', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(1200);

    // Solve Balance Latch cleanly to parry & rebound!
    const latchText = await page.locator('#latch-overlay .tf-latch-prompt').innerText();
    const latchAnswer = solveLatchPrompt(latchText);
    await page.locator(`#latch-overlay .tf-latch-key:has-text("${latchAnswer}")`).click();
    await page.waitForTimeout(1000);

    // If battle returned to player_input, snap & fire a winning/follow-up equation
    const postLatchSnap = await page.evaluate(() => window.TenfoldAPI.state.getSnapshot());
    if (postLatchSnap.mode === 'battle' && postLatchSnap.battle?.phase === 'player_input') {
      const finishIndices = await page.evaluate(() => {
        const snap = window.TenfoldAPI.state.getSnapshot();
        const needed = snap.battle.targetStability + snap.battle.targetArmor;
        const btns = Array.from(document.querySelectorAll('#hud-bottom .tf-snap-block:not([hidden])'));
        const vals = btns.map((b) => Number(b.dataset.value));
        const single = vals.findIndex((v) => v === needed);
        if (single >= 0) return [single];
        for (let i = 0; i < vals.length; i += 1) {
          for (let j = i + 1; j < vals.length; j += 1) {
            if (vals[i] + vals[j] === needed) return [i, j];
          }
        }
        return [0];
      });
      for (const idx of finishIndices) {
        const b = page.locator('#hud-bottom .tf-snap-block:not([hidden])').nth(idx);
        if (await b.isVisible() && (await b.isEnabled())) {
          await b.click();
          await page.waitForTimeout(550);
        }
      }
      await page.waitForTimeout(650);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1200);
    }

    // -----------------------------------------------------------------------
    // SCENE 4: Live Grade 3 Slider + [x ARRAY] Battle Showcase!
    // -----------------------------------------------------------------------
    const midSnap = await page.evaluate(() => window.TenfoldAPI.state.getSnapshot());
    if (midSnap.mode === 'station') {
      await page.waitForTimeout(900);
      await page.click('#btn-battle-continue');
      await page.waitForTimeout(600);
    } else if (midSnap.mode === 'battle') {
      if (midSnap.battle?.phase === 'balance_latch') {
        const lt = await page.locator('#latch-overlay .tf-latch-prompt').innerText();
        const ans = solveLatchPrompt(lt);
        await page.keyboard.press(String(ans));
        await page.waitForTimeout(600);
      }
      // Slide live to Grade 3 right inside battle to show [x ARRAY] unlock!
      await setRangeValue(page, '#hud-grade-slider', 3);
      await page.waitForTimeout(900);
    }

    const preG3Snap = await page.evaluate(() => window.TenfoldAPI.state.getSnapshot());
    if (preG3Snap.mode === 'overworld') {
      // Slide HUD to Grade 3 and engage next wild construct
      await setRangeValue(page, '#hud-grade-slider', 3);
      await page.waitForTimeout(750);
      await page.click('#btn-ow-wild');
      await page.waitForSelector('#hud-bottom', { state: 'visible' });
      await page.waitForTimeout(900);
    }

    // Demonstrate [x ARRAY] multiplication equation on OP-TEN rail in Grade 3!
    const g3Snap = await page.evaluate(() => window.TenfoldAPI.state.getSnapshot());
    if (g3Snap.mode === 'battle' && g3Snap.battle?.phase === 'player_input') {
      const blocks = page.locator('#hud-bottom .tf-snap-block:not([hidden])');
      const count = await blocks.count();
      if (count >= 2) {
        await blocks.nth(0).click();
        await page.waitForTimeout(550);
        await page.keyboard.press('x');
        await page.waitForTimeout(550);
        await blocks.nth(1).click();
        await page.waitForTimeout(1100);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1300);
      }
    }

    // -----------------------------------------------------------------------
    // SCENE 5: 3-Ring Archival Figura Folio & Anodized Ten-Block Fusion Lab
    // -----------------------------------------------------------------------
    await page.keyboard.press('Tab');
    await page.waitForSelector('#folio-modal', { state: 'visible' });
    await page.waitForTimeout(1300);

    // Flip through DOMINO, ORIGAMI, TANGRAM, TEN-BLOCK tabs to show assembled portraits
    for (const family of ['DOMINO', 'ORIGAMI', 'TANGRAM', 'TEN-BLOCK']) {
      const tab = page.locator(`#folio-modal .tf-binder-tab:has-text("${family}")`);
      if (await tab.isVisible()) {
        await tab.click();
        await page.waitForTimeout(900);
      }
    }

    // Close Folio
    await page.keyboard.press('Escape');
    await page.waitForTimeout(450);

    // -----------------------------------------------------------------------
    // SCENE 6: The Looseleaf Drafts — 8-Node Procedural Blueprint Run
    // -----------------------------------------------------------------------
    await page.evaluate(() => {
      window.TenfoldAPI.run.startCustomDraft({
        zone: 'zone-1',
        targetSkill: 'bonds_to_10',
        cozyMode: true,
        gradeLevel: 3,
      });
    });
    await page.waitForSelector('#drafts-overlay', { state: 'visible' });
    await page.waitForTimeout(1100);

    // Cycle across Toymaker Kit classes briefly
    const tangramBtn = page.locator('#drafts-overlay button:has-text("TANGRAM GEOMETER")');
    if (await tangramBtn.isVisible()) {
      await tangramBtn.click();
      await page.waitForTimeout(750);
    }
    const base10Btn = page.locator('#drafts-overlay button:has-text("BASE-10 ENGINEER")');
    if (await base10Btn.isVisible()) {
      await base10Btn.click();
      await page.waitForTimeout(950);
    }

    // Final clean exit to Unitville Plaza hero shot
    await page.keyboard.press('Escape');
    await page.waitForSelector('#overworld-bar', { state: 'visible' });
    await page.waitForTimeout(1000);

    await context.close();
    recordedWebmPath = await videoHandle.path();
  } finally {
    if (browser) await browser.close();
    serverProc.kill();
  }

  if (!recordedWebmPath || !fs.existsSync(recordedWebmPath)) {
    throw new Error('Playwright failed to save raw .webm video.');
  }

  console.log(`[record-play-video] Raw WebM captured: ${recordedWebmPath}`);

  // Transcode to crisp H.264 MP4 and mux seamlessly looped Zone 1 felt-marimba soundtrack
  const hasBgm = fs.existsSync(BGM_OGG);
  const ffmpegArgs = hasBgm
    ? [
        '-y',
        '-i',
        recordedWebmPath,
        '-stream_loop',
        '-1',
        '-i',
        BGM_OGG,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-r',
        '30',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-af',
        'volume=0.85,afade=t=in:st=0:d=0.8',
        '-shortest',
        '-movflags',
        '+faststart',
        OUT_MP4,
      ]
    : [
        '-y',
        '-i',
        recordedWebmPath,
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-r',
        '30',
        '-movflags',
        '+faststart',
        OUT_MP4,
      ];

  const enc = spawnSync('ffmpeg', ffmpegArgs, { encoding: 'utf8' });
  if (enc.status !== 0) {
    throw new Error(`ffmpeg transcode failed:\n${enc.stderr}`);
  }

  fs.rmSync(TMP_VIDEO_DIR, { recursive: true, force: true });

  const stat = fs.statSync(OUT_MP4);
  console.log(
    `[record-play-video] DONE -> ${OUT_MP4} (${(stat.size / (1024 * 1024)).toFixed(2)} MB, audio=${hasBgm ? 'zone1_marimba_loop' : 'none'})`
  );
}

main().catch((err) => {
  console.error(`[record-play-video] ERROR: ${err.message}`);
  process.exit(1);
});
