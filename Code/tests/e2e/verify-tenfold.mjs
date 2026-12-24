import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const codeRoot = path.resolve(__dirname, '..', '..');
const workspaceRoot = path.resolve(codeRoot, '..');
const qaDir = path.join(workspaceRoot, 'Artifacts', 'qa');
const reportPath = path.join(qaDir, 'qa-report.json');

const PREVIEW_PORT = 4174;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}/`;
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function assert(condition, message) {
  if (!condition) {
    throw new Error(`QA ASSERTION FAILED: ${message}`);
  }
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

function solveLatchPrompt(text) {
  const match = text.match(/(\d+)\s*([+\-x×])\s*_\s*=\s*(\d+)/i);
  if (!match) {
    throw new Error(`Unable to parse Balance-Latch prompt: "${text}"`);
  }
  const left = Number(match[1]);
  const op = match[2];
  const target = Number(match[3]);
  if (op === '+') return target - left;
  if (op === '-') return left - target;
  return Math.round(target / left);
}

async function main() {
  fs.mkdirSync(qaDir, { recursive: true });

  const viteBin = path.join(codeRoot, 'node_modules', 'vite', 'bin', 'vite.js');
  assert(fs.existsSync(viteBin), `Missing Vite binary at ${viteBin}`);
  assert(fs.existsSync(CHROME_PATH), `Missing system Chrome at ${CHROME_PATH}`);

  const previewProc = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT)],
    {
      cwd: codeRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let serverStdout = '';
  let serverStderr = '';
  let resolvedPreviewUrl = null;

  const previewReadyPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for vite preview URL. stdout=${serverStdout} stderr=${serverStderr}`));
    }, 15000);

    previewProc.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      serverStdout += text;
      // Strip ANSI escape codes before parsing Local URL
      const clean = serverStdout.replace(/\x1b\[[0-9;]*m/g, '');
      const match = clean.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
      if (match && !resolvedPreviewUrl) {
        resolvedPreviewUrl = match[0];
        clearTimeout(timer);
        resolve(resolvedPreviewUrl);
      }
    });

    previewProc.stderr.on('data', (chunk) => {
      serverStderr += chunk.toString();
    });

    previewProc.on('exit', (code) => {
      if (!resolvedPreviewUrl) {
        clearTimeout(timer);
        reject(new Error(`vite preview exited prematurely with code ${code}: ${serverStderr}`));
      }
    });
  });

  let browser = null;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const activeUrl = await previewReadyPromise;
    await waitForServer(activeUrl);

    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-gpu-sandbox',
        '--window-size=1280,800',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    const failedRequests = [];
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedRequests.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const loc = msg.location()?.url ?? '';
        consoleErrors.push(loc ? `${msg.text()} (${loc})` : msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    // 1. Load Title & Enter Overworld Pop-Up Spread
    await page.goto(activeUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    if (pageErrors.length > 0 || consoleErrors.length > 0) {
      throw new Error(
        `Runtime errors on boot — pageErrors: ${JSON.stringify(pageErrors)} | consoleErrors: ${JSON.stringify(consoleErrors)} | failedRequests: ${JSON.stringify(failedRequests)}`
      );
    }
    await page.waitForSelector('#btn-title-start', { state: 'visible', timeout: 8000 });
    await page.screenshot({ path: path.join(qaDir, '00_title_grade_slider.png') });
    await page.click('#btn-title-start');
    await page.waitForSelector('#overworld-bar', { state: 'visible' });
    await page.waitForTimeout(350);

    const overworldSnap = await page.evaluate(() => window.TenfoldAPI?.state.getSnapshot());
    assert(overworldSnap && overworldSnap.mode === 'overworld', 'Expected mode === "overworld"');

    const shot1 = path.join(qaDir, '01_overworld_plaza.png');
    await page.screenshot({ path: shot1 });

    // 2. Unfold Bridge 1 & Start Wild Battle
    await page.click('#btn-ow-bridge');
    await page.waitForSelector('[data-bridge-digit="4"]', { state: 'visible' });
    await page.click('[data-bridge-digit="4"]');
    await page.waitForSelector('#btn-bridge-continue', { state: 'visible' });
    await page.click('#btn-bridge-continue');
    await page.waitForSelector('#btn-ow-wild', { state: 'visible' });
    await page.click('#btn-ow-wild');
    await page.waitForSelector('#hud-bottom', { state: 'visible' });
    await page.waitForTimeout(250);

    const tacticalGap = await page.evaluate(() => window.TenfoldAPI?.board.getTacticalGap());
    assert(tacticalGap && tacticalGap.active === true, 'Expected active battle from board.getTacticalGap()');
    assert(tacticalGap.gap > 0, `Expected positive tactical gap, got ${tacticalGap.gap}`);

    // Install MutationObserver on #hud-bottom BEFORE snapping blocks & firing
    await page.evaluate(() => {
      window.__hudBottomElementRebuilds = 0;
      const target = document.getElementById('hud-bottom');
      if (target) {
        const obs = new MutationObserver((records) => {
          for (const rec of records) {
            if (rec.type === 'childList') {
              for (const n of rec.addedNodes) {
                if (n.nodeType === Node.ELEMENT_NODE) window.__hudBottomElementRebuilds += 1;
              }
              for (const n of rec.removedNodes) {
                if (n.nodeType === Node.ELEMENT_NODE) window.__hudBottomElementRebuilds += 1;
              }
            }
          }
        });
        obs.observe(target, { childList: true, subtree: true });
        window.__hudBottomObserver = obs;
      }
    });

    // Snap a block onto the OP-TEN rail (prefer non-bullseye single block so Pipcub survives into Balance Latch)
    const battleSnapBefore = await page.evaluate(() => window.TenfoldAPI?.state.getSnapshot());
    assert(battleSnapBefore?.battle?.handValues?.length > 0, 'Expected non-empty hand in battle');

    const chosenBlockIndex = await page.evaluate(() => {
      const snap = window.TenfoldAPI.state.getSnapshot();
      const gap = snap.battle.gap;
      const lethalVal = snap.battle.targetStability + snap.battle.targetArmor;
      const buttons = Array.from(document.querySelectorAll('#hud-bottom .tf-snap-block:not([hidden])'));
      const safeIdx = buttons.findIndex((b) => {
        const v = Number(b.dataset.value);
        return v !== gap && v !== lethalVal && v < lethalVal;
      });
      if (safeIdx >= 0) return safeIdx;
      const nonLethalIdx = buttons.findIndex((b) => {
        const v = Number(b.dataset.value);
        return v !== gap && v !== lethalVal;
      });
      return nonLethalIdx >= 0 ? nonLethalIdx : 0;
    });

    const visibleBlocks = page.locator('#hud-bottom .tf-snap-block:not([hidden])');
    await visibleBlocks.nth(chosenBlockIndex).click();
    await page.waitForTimeout(180);

    const battleSnapSnapped = await page.evaluate(() => window.TenfoldAPI?.state.getSnapshot());
    assert(
      battleSnapSnapped?.battle?.railExpression && battleSnapSnapped.battle.railExpression.length > 0,
      'Expected non-empty railExpression after snapping a block'
    );

    const shot2 = path.join(qaDir, '02_battle_opten.png');
    await page.screenshot({ path: shot2 });

    // 3. Fire equation -> verify Balance-Latch Overlay -> solve via keyboard digit
    await page.keyboard.press('Enter');
    await page.waitForSelector('#latch-overlay', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(180);

    const latchSnap = await page.evaluate(() => window.TenfoldAPI?.state.getSnapshot());
    assert(latchSnap?.battle?.phase === 'balance_latch', `Expected balance_latch phase, got ${latchSnap?.battle?.phase}`);

    const shot3 = path.join(qaDir, '03_balance_latch.png');
    await page.screenshot({ path: shot3 });

    const latchPromptText = await page.locator('#latch-overlay .tf-latch-prompt').innerText();
    const missingDigit = solveLatchPrompt(latchPromptText);
    assert(missingDigit >= 0 && missingDigit <= 9, `Expected latch digit 0..9, got ${missingDigit}`);

    const hpBeforeLatch = latchSnap.squad[0].hp;
    await page.keyboard.press(String(missingDigit));
    await page.waitForTimeout(250);

    const afterLatchSnap = await page.evaluate(() => window.TenfoldAPI?.state.getSnapshot());
    const latchHidden = await page.locator('#latch-overlay').isHidden();
    assert(latchHidden, 'Expected #latch-overlay to hide after solving latch');
    assert(
      afterLatchSnap.mode === 'station' || afterLatchSnap.battle?.phase === 'player_input',
      `Expected return to player_input or battle capture result, got mode=${afterLatchSnap.mode} phase=${afterLatchSnap.battle?.phase}`
    );
    assert(afterLatchSnap.squad[0].hp >= hpBeforeLatch, 'Expected parried Balance Latch to negate incoming HP loss');

    const hudBottomChildMutations = await page.evaluate(() => {
      if (window.__hudBottomObserver) {
        window.__hudBottomObserver.disconnect();
      }
      return window.__hudBottomElementRebuilds ?? 0;
    });
    assert(
      hudBottomChildMutations === 0,
      `Expected 0 mid-battle DOM element rebuilds inside #hud-bottom, saw ${hudBottomChildMutations}`
    );

    // If capture finished the encounter, continue to spread before opening Folio
    if (afterLatchSnap.mode === 'station') {
      await page.click('#btn-battle-continue');
      await page.waitForTimeout(150);
    }

    // 4. Open 3-Ring Figura Folio & Block-Fusion Workbench (Tab)
    await page.keyboard.press('Tab');
    await page.waitForSelector('#folio-modal', { state: 'visible' });
    await page.waitForTimeout(250);

    const folioSnap = await page.evaluate(() => window.TenfoldAPI?.state.getSnapshot());
    assert(folioSnap?.mode === 'folio', `Expected mode === "folio", got ${folioSnap?.mode}`);

    const shot4 = path.join(qaDir, '04_figura_folio.png');
    await page.screenshot({ path: shot4 });

    // 5. Test TenfoldAPI RPC blocks.queueTargetFacts + run.startCustomDraft
    const rpcResult = await page.evaluate(() => {
      const rpcResp = window.TenfoldAPI.rpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'blocks.queueTargetFacts',
        params: { facts: [{ op: 'add', a: 8, b: 7 }] },
      });
      const draftState = window.TenfoldAPI.run.startCustomDraft({
        zone: 'zone-1',
        targetSkill: 'bonds_to_10',
        cozyMode: true,
      });
      return { rpcResp, draftState };
    });

    assert(rpcResult.rpcResp?.result?.queued === 1, 'Expected RPC blocks.queueTargetFacts queued === 1');
    assert(rpcResult.draftState?.nodes?.length === 8, 'Expected 8-node custom draft run');

    await page.waitForSelector('#drafts-overlay', { state: 'visible' });
    await page.waitForTimeout(250);

    const shot5 = path.join(qaDir, '05_looseleaf_drafts.png');
    await page.screenshot({ path: shot5 });

    // Close Drafts to Overworld, verify Grade 1 -> Grade 3 slider sync, and measure 60-frame budget
    await page.keyboard.press('Escape');
    await page.waitForSelector('#overworld-bar', { state: 'visible' });

    const gradeRpcRes = await page.evaluate(() =>
      window.TenfoldAPI?.rpc({
        jsonrpc: '2.0',
        id: 2,
        method: 'settings.setGradeLevel',
        params: { gradeLevel: 3 },
      })
    );
    assert(
      gradeRpcRes && !gradeRpcRes.error && gradeRpcRes.result?.gradeLevel === 3 && gradeRpcRes.result?.arrayUnlocked === true,
      `Expected Grade 3 RPC scaling with arrayUnlocked=true, got ${JSON.stringify(gradeRpcRes)}`
    );
    const hudSliderVal = await page.locator('#hud-grade-slider').inputValue();
    assert(hudSliderVal === '3', `Expected #hud-grade-slider synced to 3, got ${hudSliderVal}`);

    const frameStats = await page.evaluate(async () => {
      const deltas = [];
      await new Promise((resolve) => {
        let last = performance.now();
        let count = 0;
        function step(now) {
          if (count > 0) {
            deltas.push(now - last);
          }
          last = now;
          count += 1;
          if (count > 60) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      });
      const sorted = [...deltas].sort((a, b) => a - b);
      const sum = deltas.reduce((acc, v) => acc + v, 0);
      const avgMs = sum / deltas.length;
      const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      const maxMs = sorted[sorted.length - 1];
      return {
        sampleCount: deltas.length,
        avgMs: Number(avgMs.toFixed(2)),
        p95Ms: Number(p95Ms.toFixed(2)),
        maxMs: Number(maxMs.toFixed(2)),
      };
    });

    // 6. Verify ?visualTheme=obsidian&gradeLevel=2.5 URL parameter harmonization
    await page.goto(`${activeUrl}?visualTheme=obsidian&gradeLevel=2.5`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#tenfold-app');
    const themeCheck = await page.evaluate(() => ({
      appDataTheme: document.getElementById('tenfold-app')?.getAttribute('data-theme'),
      htmlDataTheme: document.documentElement.getAttribute('data-theme'),
      apiVisualTheme: window.TenfoldAPI?.state.getSnapshot().visualTheme,
      apiGradeLevel: window.TenfoldAPI?.state.getSnapshot().gradeLevel,
    }));

    assert(themeCheck.appDataTheme === 'obsidian', `Expected #tenfold-app data-theme="obsidian", got ${themeCheck.appDataTheme}`);
    assert(themeCheck.htmlDataTheme === 'obsidian', `Expected <html> data-theme="obsidian", got ${themeCheck.htmlDataTheme}`);
    assert(themeCheck.apiVisualTheme === 'obsidian', `Expected snapshot.visualTheme="obsidian", got ${themeCheck.apiVisualTheme}`);
    assert(themeCheck.apiGradeLevel === 2.5, `Expected snapshot.gradeLevel=2.5 from URL, got ${themeCheck.apiGradeLevel}`);

    // Final error checks
    assert(consoleErrors.length === 0, `Encountered console.error(s): ${consoleErrors.join(' | ')}`);
    assert(pageErrors.length === 0, `Encountered pageerror(s): ${pageErrors.join(' | ')}`);

    const frameBudgetPass = frameStats.avgMs <= 16.7;

    const report = {
      status: frameBudgetPass ? 'PASS' : 'PASS_WITH_FRAME_BUDGET_NOTE',
      timestamp: new Date().toISOString(),
      viewport: { width: 1280, height: 800 },
      consoleErrors,
      pageErrors,
      hudBottomMidBattleChildMutations: hudBottomChildMutations,
      tacticalGap,
      latchPrompt: latchPromptText,
      latchSolvedDigit: missingDigit,
      rpcQueueTargetFacts: rpcResult.rpcResp,
      customDraftNodes: rpcResult.draftState.nodes.length,
      themeHarmonization: themeCheck,
      frameBudget: {
        ...frameStats,
        targetAvgMs: 16.7,
        withinTargetAvg: frameBudgetPass,
      },
      screenshots: [
        'Artifacts/qa/01_overworld_plaza.png',
        'Artifacts/qa/02_battle_opten.png',
        'Artifacts/qa/03_balance_latch.png',
        'Artifacts/qa/04_figura_folio.png',
        'Artifacts/qa/05_looseleaf_drafts.png',
      ],
    };

    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

    console.log('============================================================');
    console.log('TENFOLD E2E VISUAL & FRAME-BUDGET QA — PASS');
    console.log('============================================================');
    console.log(`Console Errors         : ${consoleErrors.length}`);
    console.log(`Page Errors            : ${pageErrors.length}`);
    console.log(`HUD Child Mutations    : ${hudBottomChildMutations}`);
    console.log(`Tactical Gap Verified  : ${tacticalGap.gap} (${tacticalGap.targetName})`);
    console.log(`Balance Latch Solved   : "${latchPromptText}" -> [${missingDigit}]`);
    console.log(`RPC Queued Facts       : ${rpcResult.rpcResp.result.queued}`);
    console.log(`Custom Draft Nodes     : ${rpcResult.draftState.nodes.length}`);
    console.log(`Theme Harmonization    : ${themeCheck.appDataTheme}`);
    console.log(
      `60-Frame Timing        : avg=${frameStats.avgMs}ms, p95=${frameStats.p95Ms}ms, max=${frameStats.maxMs}ms (target <= 16.7ms: ${frameBudgetPass})`
    );
    console.log(`QA Report              : ${reportPath}`);
    console.log('============================================================');

    assert(frameBudgetPass, `Average frame time ${frameStats.avgMs}ms exceeded 16.7ms budget`);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    previewProc.kill('SIGTERM');
    if (serverStderr.trim().length > 0 && consoleErrors.length > 0) {
      console.error('[preview stderr]', serverStderr);
    }
  }
}

main().catch((err) => {
  console.error('[verify-tenfold] FAILED:', err);
  process.exit(1);
});
