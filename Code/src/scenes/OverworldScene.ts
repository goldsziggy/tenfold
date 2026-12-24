import type {
  OverworldState,
  OverworldStationId,
  OverworldWildSpawn,
} from '../contracts/tenfold.types.ts';
import { FIGURA_BY_ID, ZONE1_STATIONS } from '../data/zone1.manifest.ts';
import { CutoutAtlasCache } from '../renderer/CutoutAtlasCache.ts';
import { CardstockFlipTracker, HingedCutoutRig } from '../renderer/HingedCutoutRig.ts';

const STAGE_W = 1280;
const STAGE_H = 800;

const INK = '#1B1B1B';
const IVORY = '#FAF7F0';
const KRAFT_LIGHT = '#D8B384';
const KRAFT_DARK = '#A57B50';
const BEECH = '#E3C598';
const COBALT = '#2563EB';
const ORANGE = '#FF5A1F';
const MUSTARD = '#E5A93C';
const SCARLET = '#D14124';

export type OverworldKeyState =
  | Set<string>
  | {
      up?: boolean;
      down?: boolean;
      left?: boolean;
      right?: boolean;
      [key: string]: boolean | undefined;
    };

export type OverworldHitResult =
  | { kind: 'station'; id: OverworldStationId }
  | { kind: 'wild'; id: string; blueprintId: string };

interface ScratchVec2 {
  x: number;
  y: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function isKeyPressed(keys: OverworldKeyState, codes: readonly string[], dirFlag: 'up' | 'down' | 'left' | 'right'): boolean {
  if (keys instanceof Set) {
    for (let i = 0; i < codes.length; i += 1) {
      if (keys.has(codes[i])) return true;
    }
    return false;
  }
  if (keys[dirFlag]) {
    return true;
  }
  for (let i = 0; i < codes.length; i += 1) {
    if (keys[codes[i]]) return true;
  }
  return false;
}

const UP_KEYS = ['KeyW', 'ArrowUp', 'w', 'W'] as const;
const DOWN_KEYS = ['KeyS', 'ArrowDown', 's', 'S'] as const;
const LEFT_KEYS = ['KeyA', 'ArrowLeft', 'a', 'A'] as const;
const RIGHT_KEYS = ['KeyD', 'ArrowRight', 'd', 'D'] as const;
const GACHAPON_CAPSULES = [
  [-12, -56, ORANGE],
  [0, -54, COBALT],
  [12, -57, '#2D936C'],
  [-8, -68, SCARLET],
  [6, -69, MUSTARD],
  [0, -78, '#9B51E0'],
] as const;

/**
 * Open Hardcover Pop-Up Storybook Overworld Scene (`1280x800`).
 * Left page: Unitville Plaza architectural math buildings & interactive stations.
 * Center spine: Stepped cut-paper river with 2 unfolding 1..10 wooden ruler bridges.
 * Right page: 3 layered corrugated-cardboard Wild Diorama plateaus with patrolling Figuras.
 */
export class OverworldScene {
  private readonly rig: HingedCutoutRig;
  private readonly kidFlip = new CardstockFlipTracker();
  private spreadCache: HTMLCanvasElement | null = null;
  private spreadBaked = false;

  // Smooth bridge unfold progress (0 = folded vertically, 1 = flat across river)
  private bridgeUnfold1 = 0;
  private bridgeUnfold2 = 0;
  private patrolTimeSec = 0;
  private readonly scratchPos: ScratchVec2 = { x: 0, y: 0 };

  constructor(atlasCache?: CutoutAtlasCache) {
    const cache = atlasCache ?? new CutoutAtlasCache();
    this.rig = new HingedCutoutRig(cache);
  }

  public update(dtSec: number, state: OverworldState, keys: OverworldKeyState): void {
    const dt = Math.max(0, Math.min(0.05, dtSec));
    this.patrolTimeSec += dt;

    // Smoothly animate bridge unfold progress
    const target1 = state.unlockedBridges.includes('bridge_lock_1') ? 1 : 0;
    const target2 = state.unlockedBridges.includes('bridge_lock_2') ? 1 : 0;
    this.bridgeUnfold1 += (target1 - this.bridgeUnfold1) * Math.min(1, dt * 6.5);
    this.bridgeUnfold2 += (target2 - this.bridgeUnfold2) * Math.min(1, dt * 6.5);

    // Input direction
    let mx = 0;
    let my = 0;
    if (isKeyPressed(keys, LEFT_KEYS, 'left')) mx -= 1;
    if (isKeyPressed(keys, RIGHT_KEYS, 'right')) mx += 1;
    if (isKeyPressed(keys, UP_KEYS, 'up')) my -= 1;
    if (isKeyPressed(keys, DOWN_KEYS, 'down')) my += 1;

    if (mx !== 0 && my !== 0) {
      const inv = 0.70710678;
      mx *= inv;
      my *= inv;
    }

    state.playerMoving = mx !== 0 || my !== 0;
    if (mx < -0.05) state.playerFacing = -1;
    else if (mx > 0.05) state.playerFacing = 1;

    if (state.playerMoving) {
      const speedX = 0.21;
      const speedY = 0.27;
      let nextX = Math.max(0.11, Math.min(0.87, state.playerX + mx * speedX * dt));
      const nextY = Math.max(0.28, Math.min(0.76, state.playerY + my * speedY * dt));

      // Center river spine collision (x in 0.445..0.555) unless crossing an unlocked bridge
      const inRiverX = nextX > 0.445 && nextX < 0.555;
      if (inRiverX) {
        const canUseBridge1 = target1 === 1 && nextY >= 0.58 && nextY <= 0.7;
        const canUseBridge2 = target2 === 1 && nextY >= 0.34 && nextY <= 0.46;
        if (!canUseBridge1 && !canUseBridge2) {
          nextX = state.playerX <= 0.5 ? Math.min(nextX, 0.445) : Math.max(nextX, 0.555);
        }
      }

      state.playerX = nextX;
      state.playerY = nextY;
    }

    // Update nearbyStationId (stations & bridges)
    let bestStation: OverworldStationId | null = null;
    let bestStationDist = 0.095;
    for (let i = 0; i < ZONE1_STATIONS.length; i += 1) {
      const st = ZONE1_STATIONS[i];
      const dx = state.playerX - st.x;
      const dy = (state.playerY - st.y) * 0.85;
      const d = Math.hypot(dx, dy);
      if (d < bestStationDist) {
        bestStationDist = d;
        bestStation = st.id;
      }
    }
    state.nearbyStationId = bestStation;

    // Update nearbyWildId against live patrol positions
    let bestWild: string | null = null;
    let bestWildDist = 0.075;
    for (let i = 0; i < state.spawns.length; i += 1) {
      const sp = state.spawns[i];
      if (sp.defeated) continue;
      this.computeSpawnNormPos(sp, this.patrolTimeSec, this.scratchPos);
      const dx = state.playerX - this.scratchPos.x;
      const dy = (state.playerY - this.scratchPos.y) * 0.85;
      const d = Math.hypot(dx, dy);
      if (d < bestWildDist) {
        bestWildDist = d;
        bestWild = sp.id;
      }
    }
    state.nearbyWildId = bestWild;
  }

  public hitTest(
    canvasX: number,
    canvasY: number,
    state: OverworldState
  ): OverworldHitResult | null {
    // 1. Check living Wild Figuras first (they sit on top of plateaus)
    for (let i = state.spawns.length - 1; i >= 0; i -= 1) {
      const sp = state.spawns[i];
      if (sp.defeated) continue;
      this.computeSpawnNormPos(sp, this.patrolTimeSec, this.scratchPos);
      const sx = this.scratchPos.x * STAGE_W;
      const sy = this.scratchPos.y * STAGE_H;
      if (
        canvasX >= sx - 46 &&
        canvasX <= sx + 46 &&
        canvasY >= sy - 102 &&
        canvasY <= sy + 22
      ) {
        return { kind: 'wild', id: sp.id, blueprintId: sp.blueprintId };
      }
    }

    // 2. Check Interactive Stations & Bridges
    for (let i = 0; i < ZONE1_STATIONS.length; i += 1) {
      const st = ZONE1_STATIONS[i];
      const sx = st.x * STAGE_W;
      const sy = st.y * STAGE_H;
      const halfW = st.page === 'bridge' ? 76 : st.id === 'architect_studio' ? 88 : 66;
      const topH = st.id === 'architect_studio' ? 116 : 74;
      const botH = 38;
      if (
        canvasX >= sx - halfW &&
        canvasX <= sx + halfW &&
        canvasY >= sy - topH &&
        canvasY <= sy + botH
      ) {
        return { kind: 'station', id: st.id };
      }
    }

    return null;
  }

  public render(ctx: CanvasRenderingContext2D, state: OverworldState, timeSec: number): void {
    this.patrolTimeSec = timeSec;

    // Ensure bridges reflect state immediately even on first render before update()
    const target1 = state.unlockedBridges.includes('bridge_lock_1') ? 1 : 0;
    const target2 = state.unlockedBridges.includes('bridge_lock_2') ? 1 : 0;
    if (Math.abs(target1 - this.bridgeUnfold1) > 0.99 && timeSec < 0.1) {
      this.bridgeUnfold1 = target1;
    }
    if (Math.abs(target2 - this.bridgeUnfold2) > 0.99 && timeSec < 0.1) {
      this.bridgeUnfold2 = target2;
    }

    // 1. Pre-baked Desk + Open Hardcover Storybook Base + Cobblestones + Cardboard Plateaus
    if (!this.spreadBaked) {
      this.bakeSpread();
    }
    if (this.spreadCache) {
      ctx.drawImage(this.spreadCache, 0, 0);
    } else {
      this.paintSpreadDirect(ctx);
    }

    // 2. Animated water shimmer along the stepped cut-paper river
    this.renderRiverShimmer(ctx, timeSec);

    // 3. Left Page Pop-Up Architectural Buildings & Interactive Plaza Stations
    this.renderPlazaArchitecture(ctx, state, timeSec);

    // 4. Center Spine Wooden 1..10 Ruler Bridges (Folded vertically when locked, flat when unlocked)
    this.renderRulerBridge(
      ctx,
      640,
      0.4 * STAGE_H,
      this.bridgeUnfold2,
      state.nearbyStationId === 'bridge_lock_2',
      'NORTH RULER SPAN',
      timeSec
    );
    this.renderRulerBridge(
      ctx,
      640,
      0.64 * STAGE_H,
      this.bridgeUnfold1,
      state.nearbyStationId === 'bridge_lock_1',
      'RULER BRIDGE 1-10',
      timeSec
    );

    // 5. Right Page Wild Diorama Patrolling Figuras + Nameplate Tabs
    this.renderWildSpawns(ctx, state, timeSec);

    // 6. Paper-Cutout Toymaker Kid Avatar + Nearby Interaction Prompt Pill
    this.renderToymakerKid(ctx, state, timeSec);
    this.renderNearbyPrompt(ctx, state, timeSec);
  }

  private computeSpawnNormPos(
    spawn: OverworldWildSpawn,
    timeSec: number,
    out: ScratchVec2
  ): void {
    const t = timeSec * 1.05 + spawn.phase;
    out.x = spawn.x + Math.cos(t) * spawn.patrolRadius;
    out.y = spawn.y + Math.sin(t * 0.8) * (spawn.patrolRadius * 0.52);
  }

  private bakeSpread(): void {
    this.spreadBaked = true;
    if (typeof document === 'undefined') {
      return;
    }
    const offscreen = document.createElement('canvas');
    offscreen.width = STAGE_W;
    offscreen.height = STAGE_H;
    const octx = offscreen.getContext('2d');
    if (!octx) {
      return;
    }
    this.paintSpreadDirect(octx);
    this.spreadCache = offscreen;
  }

  private paintSpreadDirect(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Sunlit Warm Oak / Beechwood Drafting Tabletop (#D5B387)
    const deskGrad = ctx.createLinearGradient(0, 0, STAGE_W, STAGE_H);
    deskGrad.addColorStop(0, '#E6CAA0');
    deskGrad.addColorStop(0.45, '#D5B387');
    deskGrad.addColorStop(0.82, '#C29B6B');
    deskGrad.addColorStop(1, '#AE8556');
    ctx.fillStyle = deskGrad;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // Subtle horizontal oak planks + organic wavy wood grain fibers (baked once!)
    for (let py = 36; py < STAGE_H; py += 58) {
      // Alternating subtle plank warmth
      ctx.fillStyle = (py / 58) % 2 === 0 ? 'rgba(255, 245, 224, 0.06)' : 'rgba(92, 58, 24, 0.05)';
      ctx.fillRect(0, py, STAGE_W, 58);

      // Plank seam groove
      ctx.strokeStyle = 'rgba(86, 54, 24, 0.17)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(STAGE_W, py);
      ctx.stroke();

      // Subtle wavy oak grain lines inside each plank
      ctx.strokeStyle = 'rgba(110, 72, 34, 0.08)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 3; g += 1) {
        const gy = py + 14 + g * 16;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(
          320,
          gy + ((g + py) % 2 === 0 ? 4 : -4),
          760,
          gy + ((g + py) % 2 === 0 ? -3 : 3),
          STAGE_W,
          gy + 1
        );
        ctx.stroke();
      }
    }

    // Warm sunlit diagonal window beams streaming from upper-left (matches 03_decimal_boulevard.jpg!)
    ctx.save();
    const sunGrad = ctx.createLinearGradient(0, 0, 560, 440);
    sunGrad.addColorStop(0, 'rgba(255, 251, 236, 0.30)');
    sunGrad.addColorStop(0.55, 'rgba(255, 248, 224, 0.11)');
    sunGrad.addColorStop(1, 'rgba(255, 248, 224, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(540, 0);
    ctx.lineTo(310, 440);
    ctx.lineTo(0, 320);
    ctx.closePath();
    ctx.fill();

    // Soft window mullion sun-stripe highlight
    ctx.fillStyle = 'rgba(255, 250, 232, 0.12)';
    ctx.beginPath();
    ctx.moveTo(110, 0);
    ctx.lineTo(240, 0);
    ctx.lineTo(80, 260);
    ctx.lineTo(0, 200);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Desk accessories: Bottom viridian cutting mat + brass vernier calipers + set-square + pencil
    this.paintDeskProps(ctx);

    // 2. Open Hardcover Pop-Up Storybook Spread Shadow & Slate-Cobalt Cloth Cover
    // Wide ambient table shadow
    drawRoundedRect(ctx, 74, 140, 1148, 578, 12);
    ctx.fillStyle = 'rgba(34, 22, 10, 0.22)';
    ctx.fill();
    // Tight grounded book contact shadow
    drawRoundedRect(ctx, 70, 134, 1146, 576, 10);
    ctx.fillStyle = 'rgba(28, 18, 8, 0.34)';
    ctx.fill();

    // Deep slate-cobalt cloth hardcover binding peeking around perimeter
    const coverGrad = ctx.createLinearGradient(62, 124, 1218, 706);
    coverGrad.addColorStop(0, '#36607E');
    coverGrad.addColorStop(0.5, '#2A506B');
    coverGrad.addColorStop(1, '#1E3C52');
    drawRoundedRect(ctx, 64, 124, 1152, 578, 9);
    ctx.fillStyle = coverGrad;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Spine hinge recess tab at bottom center of cloth binding
    ctx.fillStyle = '#1B364A';
    drawRoundedRect(ctx, 618, 684, 44, 22, 5);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Visible stacked cream paper page-edge striations along LEFT, RIGHT, and BOTTOM!
    this.paintBookPageEdges(ctx);

    // 3. Left Storybook Page (Unitville Plaza Warm Ivory Courtyard + Cobblestone Promenade)
    const leftPageGrad = ctx.createLinearGradient(86, 140, 640, 668);
    leftPageGrad.addColorStop(0, '#F7F1E4');
    leftPageGrad.addColorStop(0.75, '#EFE6D4');
    leftPageGrad.addColorStop(1, '#E2D6BF');
    ctx.fillStyle = leftPageGrad;
    ctx.fillRect(86, 140, 554, 528);

    // Subtle sage paper-grass lawn borders along top-left & front-right plaza rim
    ctx.fillStyle = '#C2CF8E';
    ctx.beginPath();
    ctx.moveTo(86, 140);
    ctx.lineTo(590, 140);
    ctx.quadraticCurveTo(560, 200, 490, 224);
    ctx.lineTo(240, 250);
    ctx.quadraticCurveTo(130, 320, 120, 440);
    ctx.lineTo(86, 440);
    ctx.closePath();
    ctx.fill();

    // Subtle sage lawn island by the river edge (matches 03_decimal_boulevard.jpg!)
    ctx.beginPath();
    ctx.moveTo(492, 480);
    ctx.quadraticCurveTo(558, 466, 594, 526);
    ctx.quadraticCurveTo(604, 622, 552, 668);
    ctx.lineTo(440, 668);
    ctx.quadraticCurveTo(476, 590, 492, 480);
    ctx.closePath();
    ctx.fillStyle = '#B8C984';
    ctx.fill();

    // Subtle archival dot-grid overlay across plaza page
    ctx.fillStyle = 'rgba(128, 108, 82, 0.22)';
    for (let gx = 104; gx < 596; gx += 22) {
      for (let gy = 158; gy < 654; gy += 22) {
        ctx.fillRect(gx, gy, 2.2, 2.2);
      }
    }

    // Warm stone-cobble circular plaza paving (baked once!)
    this.paintCobblestonePlaza(ctx);

    // 4. Right Storybook Page Base (Warm Sunlit Kraft / Terracotta Desert Diorama)
    const rightPageGrad = ctx.createLinearGradient(640, 140, 1194, 668);
    rightPageGrad.addColorStop(0, '#E3D1B6');
    rightPageGrad.addColorStop(0.5, '#EAD8BE');
    rightPageGrad.addColorStop(1, '#DEC49F');
    ctx.fillStyle = rightPageGrad;
    ctx.fillRect(640, 140, 554, 528);

    // Subtle kraft paper speckle on right page
    let seed = 9091;
    for (let i = 0; i < 650; i += 1) {
      seed = (seed * 16807) % 2147483647;
      const sx = 648 + (seed % 540);
      seed = (seed * 16807) % 2147483647;
      const sy = 146 + (seed % 516);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 248, 232, 0.14)' : 'rgba(110, 74, 38, 0.08)';
      ctx.fillRect(sx, sy, 2, 1.5);
    }

    // 5. Three Multi-Tiered Sculpted Corrugated-Cardboard Wild Plateaus on Right Page
    this.paintWildPlateaus(ctx);

    // 6. Center Spine — 6 Overlapping Sinuous Cut-Paper River Wave Strata with Cast Shadows!
    this.paintCutPaperRiver(ctx);

    // Crisp inner page border frame
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(86, 140, 1108, 528);

    // Realistic central spine curve valley shadow & highlight
    const spineGrad = ctx.createLinearGradient(610, 0, 670, 0);
    spineGrad.addColorStop(0, 'rgba(27, 22, 16, 0)');
    spineGrad.addColorStop(0.42, 'rgba(27, 22, 16, 0.18)');
    spineGrad.addColorStop(0.5, 'rgba(22, 18, 12, 0.34)');
    spineGrad.addColorStop(0.54, 'rgba(255, 250, 238, 0.18)');
    spineGrad.addColorStop(0.68, 'rgba(27, 22, 16, 0.08)');
    spineGrad.addColorStop(1, 'rgba(27, 22, 16, 0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(610, 140, 60, 528);

    // Decorative Plaza Picket Fences, Cast-Iron Streetlamps, Park Benches & Origami Trees
    this.paintPlazaFencesAndTrees(ctx);

    ctx.restore();
  }

  private paintBookPageEdges(ctx: CanvasRenderingContext2D): void {
    // Left stacked cream page edges (14px thick)
    ctx.fillStyle = '#E6DEC9';
    ctx.fillRect(72, 146, 14, 522);
    ctx.strokeStyle = '#9D8F76';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let px = 75; px < 85; px += 3) {
      ctx.moveTo(px, 148);
      ctx.lineTo(px, 666);
    }
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(72, 146, 14, 522);

    // Right stacked cream page edges (14px thick)
    ctx.fillStyle = '#DCD3BC';
    ctx.fillRect(1194, 146, 14, 522);
    ctx.strokeStyle = '#92846C';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let px = 1197; px < 1207; px += 3) {
      ctx.moveTo(px, 148);
      ctx.lineTo(px, 666);
    }
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(1194, 146, 14, 522);

    // Bottom stacked cream page edges curving gently into the central spine!
    // Left half
    ctx.beginPath();
    ctx.moveTo(72, 668);
    ctx.lineTo(638, 668);
    ctx.lineTo(638, 692);
    ctx.quadraticCurveTo(618, 686, 588, 692);
    ctx.lineTo(78, 692);
    ctx.closePath();
    ctx.fillStyle = '#E5DCC7';
    ctx.fill();

    // Right half
    ctx.beginPath();
    ctx.moveTo(642, 668);
    ctx.lineTo(1208, 668);
    ctx.lineTo(1202, 692);
    ctx.lineTo(692, 692);
    ctx.quadraticCurveTo(662, 686, 642, 692);
    ctx.closePath();
    ctx.fillStyle = '#DFD5BE';
    ctx.fill();

    // Fine horizontal stacked paper-leaf striations
    ctx.strokeStyle = '#998B72';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    for (let py = 672; py <= 688; py += 3.5) {
      ctx.moveTo(76, py);
      ctx.lineTo(635, py);
      ctx.moveTo(645, py);
      ctx.lineTo(1204, py);
    }
    ctx.stroke();

    // Crisp outline on bottom page blocks
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(76, 668, 562, 24);
    ctx.strokeRect(642, 668, 562, 24);
  }

  private paintCobblestonePlaza(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    // Clip to left page
    ctx.beginPath();
    ctx.rect(88, 142, 548, 524);
    ctx.clip();

    const cx = 336;
    const cy = 486;

    // Warm paved plaza base ellipse
    ctx.beginPath();
    ctx.ellipse(cx, cy, 224, 152, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#E6D7BE';
    ctx.fill();

    // Concentric stone-cobble rings (hand-laid warm sand/taupe pavers!)
    const stonePalette = ['#E9DCC4', '#DFCCA9', '#D6BE97', '#ECDFC8', '#CEB389'] as const;
    const rings = [
      { rx: 196, ry: 132, count: 44, sw: 18, sh: 10 },
      { rx: 162, ry: 108, count: 38, sw: 17, sh: 9.5 },
      { rx: 128, ry: 85, count: 30, sw: 16, sh: 9 },
      { rx: 94, ry: 62, count: 22, sw: 15, sh: 8.5 },
      { rx: 60, ry: 40, count: 14, sw: 14, sh: 8 },
    ] as const;

    for (let r = 0; r < rings.length; r += 1) {
      const ring = rings[r];
      for (let i = 0; i < ring.count; i += 1) {
        const ang = (i / ring.count) * Math.PI * 2 + r * 0.23;
        const px = cx + Math.cos(ang) * ring.rx;
        const py = cy + Math.sin(ang) * ring.ry;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.atan2(Math.cos(ang) * ring.ry, -Math.sin(ang) * ring.rx));
        drawRoundedRect(ctx, -ring.sw * 0.5, -ring.sh * 0.5, ring.sw, ring.sh, 3);
        ctx.fillStyle = stonePalette[(i * 3 + r) % stonePalette.length];
        ctx.fill();
        ctx.strokeStyle = 'rgba(128, 102, 72, 0.34)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Center compass medallion ring
    ctx.beginPath();
    ctx.ellipse(cx, cy, 28, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#DFC9A4';
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 84, 54, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.restore();
  }

  private paintDeskProps(ctx: CanvasRenderingContext2D): void {
    // 1. Strip of Viridian Self-Healing Cutting Mat along bottom desk edge
    const matX = 200;
    const matY = 724;
    const matW = 900;
    const matH = 76;

    ctx.fillStyle = 'rgba(28, 18, 8, 0.28)';
    ctx.fillRect(matX + 3, matY + 3, matW, matH);

    const matGrad = ctx.createLinearGradient(matX, matY, matX, STAGE_H);
    matGrad.addColorStop(0, '#225F4D');
    matGrad.addColorStop(1, '#174436');
    ctx.fillStyle = matGrad;
    ctx.fillRect(matX, matY, matW, matH);

    ctx.strokeStyle = 'rgba(250, 247, 240, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = matX + 20; x < matX + matW; x += 26) {
      ctx.moveTo(x, matY + 8);
      ctx.lineTo(x, STAGE_H);
    }
    for (let y = matY + 14; y < STAGE_H; y += 22) {
      ctx.moveTo(matX + 12, y);
      ctx.lineTo(matX + matW - 12, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(matX + 12, matY + 8, matW - 24, matH - 8);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(matX, matY, matW, matH);

    // 2. Realistic Brass Vernier Calipers resting across the bottom cutting mat (matches 03_decimal_boulevard.jpg!)
    ctx.save();
    ctx.translate(820, 766);
    ctx.rotate(-0.18);

    // Cast shadow
    ctx.fillStyle = 'rgba(8, 22, 16, 0.34)';
    ctx.fillRect(-26, -3, 186, 15);
    ctx.fillRect(-16, -24, 18, 52);
    ctx.fillRect(28, -22, 22, 48);

    const brassGrad = ctx.createLinearGradient(0, -10, 0, 12);
    brassGrad.addColorStop(0, '#F1D98A');
    brassGrad.addColorStop(0.5, '#C89E44');
    brassGrad.addColorStop(1, '#8D6A23');

    // Main graduated scale bar
    ctx.fillStyle = brassGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.fillRect(-24, -6, 180, 13);
    ctx.strokeRect(-24, -6, 180, 13);

    // Fixed left caliper jaw
    ctx.beginPath();
    ctx.moveTo(-24, -6);
    ctx.lineTo(-18, -28);
    ctx.lineTo(-8, -28);
    ctx.lineTo(-4, -6);
    ctx.lineTo(-4, 24);
    ctx.lineTo(-15, 24);
    ctx.lineTo(-24, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sliding vernier carriage & jaw
    ctx.beginPath();
    ctx.moveTo(22, -9);
    ctx.lineTo(54, -9);
    ctx.lineTo(54, 10);
    ctx.lineTo(36, 10);
    ctx.lineTo(30, 24);
    ctx.lineTo(20, 24);
    ctx.lineTo(22, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Upper vernier beak
    ctx.beginPath();
    ctx.moveTo(22, -9);
    ctx.lineTo(26, -26);
    ctx.lineTo(34, -26);
    ctx.lineTo(36, -9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Engraved millimeter ticks on scale bar
    ctx.strokeStyle = '#3B280D';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let tx = 58; tx <= 148; tx += 6) {
      ctx.moveTo(tx, -6);
      ctx.lineTo(tx, tx % 18 === 0 ? 1 : -1);
    }
    ctx.stroke();
    ctx.restore();

    // 3. Wooden Triangular Drafting Set-Square peeking in from left desk edge
    ctx.save();
    ctx.translate(16, 534);
    ctx.rotate(-0.22);
    ctx.fillStyle = 'rgba(38, 24, 10, 0.24)';
    ctx.beginPath();
    ctx.moveTo(-36, 98);
    ctx.lineTo(60, 98);
    ctx.lineTo(-36, -54);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-40, 92);
    ctx.lineTo(54, 92);
    ctx.lineTo(-40, -60);
    ctx.closePath();
    ctx.fillStyle = '#E8CE9F';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Cutout inner triangle
    ctx.beginPath();
    ctx.moveTo(-24, 72);
    ctx.lineTo(18, 72);
    ctx.lineTo(-24, 2);
    ctx.closePath();
    ctx.fillStyle = '#C9A272';
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 4. Wooden Ruler & Sharpened Drafting Pencil on bottom-right desk
    ctx.save();
    ctx.translate(1018, 760);
    ctx.rotate(0.28);
    ctx.fillStyle = 'rgba(22, 14, 6, 0.28)';
    ctx.fillRect(0, 2, 165, 13);

    // Raw cedar cone + graphite point
    ctx.beginPath();
    ctx.moveTo(-28, 0);
    ctx.lineTo(0, -6);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fillStyle = '#ECD2A6';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-28, 0);
    ctx.lineTo(-17, -2.5);
    ctx.lineTo(-17, 2.5);
    ctx.closePath();
    ctx.fillStyle = '#2B2E34';
    ctx.fill();

    // Natural beechwood barrel
    ctx.fillStyle = '#E0B97C';
    ctx.fillRect(0, -6, 150, 12);
    ctx.fillStyle = '#C69755';
    ctx.fillRect(0, 2, 150, 4);
    ctx.strokeRect(0, -6, 150, 12);
    ctx.restore();

    // Tiny laser-cut balsa scraps on far bottom-right table
    ctx.save();
    ctx.translate(1162, 748);
    ctx.fillStyle = '#E6CA9C';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.fillRect(0, 0, 18, 12);
    ctx.strokeRect(0, 0, 18, 12);
    ctx.rotate(0.45);
    ctx.fillRect(24, -8, 14, 14);
    ctx.strokeRect(24, -8, 14, 14);
    ctx.restore();
  }

  private paintCutPaperRiver(ctx: CanvasRenderingContext2D): void {
    // 6 overlapping sinuous cut-paper wave strata — each layer casts a crisp drop-shadow onto the one below!
    const layers = [
      { spread: 72, shift: 0, color: '#EFF6FF', stroke: '#93C5FD' },
      { spread: 58, shift: -3, color: '#BFDBFE', stroke: 'rgba(255,255,255,0.75)' },
      { spread: 46, shift: 3, color: '#60A5FA', stroke: 'rgba(255,255,255,0.68)' },
      { spread: 34, shift: -2, color: '#3B82F6', stroke: 'rgba(255,255,255,0.58)' },
      { spread: 23, shift: 2, color: '#2563EB', stroke: 'rgba(255,255,255,0.48)' },
      { spread: 12, shift: -1, color: '#1D4ED8', stroke: 'rgba(255,255,255,0.38)' },
    ] as const;

    const traceRiverBand = (spread: number, shift: number): void => {
      const cx = 640 + shift;
      ctx.beginPath();
      ctx.moveTo(cx - spread - 12, 140);
      ctx.bezierCurveTo(cx - 42 - spread, 252, cx + 44 - spread, 396, cx - 26 - spread, 526);
      ctx.bezierCurveTo(cx - 52 - spread, 596, cx + 10 - spread, 646, cx - 4 - spread, 668);
      ctx.lineTo(cx + 4 + spread, 668);
      ctx.bezierCurveTo(cx + 12 + spread, 646, cx - 46 + spread, 596, cx - 22 + spread, 526);
      ctx.bezierCurveTo(cx + 48 + spread, 396, cx - 38 + spread, 252, cx + spread + 12, 140);
      ctx.closePath();
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(548, 140, 184, 528);
    ctx.clip();

    for (let i = 0; i < layers.length; i += 1) {
      const { spread, shift, color, stroke } = layers[i];

      // Crisp offset drop-shadow cast by this cut-paper wave onto the stratum beneath!
      ctx.save();
      ctx.translate(i === 0 ? 0 : 4, 3);
      traceRiverBand(spread + (i === 0 ? 2 : 0), shift);
      ctx.fillStyle = i === 0 ? 'rgba(30, 58, 138, 0.24)' : 'rgba(15, 23, 42, 0.22)';
      ctx.fill();
      ctx.restore();

      // Main cut-paper wave band
      traceRiverBand(spread, shift);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = i === 0 ? 1.8 : 1.4;
      ctx.strokeStyle = i === 0 ? INK : stroke;
      ctx.stroke();
    }

    // Crisp foam-white paper wave crest slivers along the river flow
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(618, 224);
    ctx.quadraticCurveTo(632, 260, 622, 294);
    ctx.moveTo(654, 344);
    ctx.quadraticCurveTo(664, 384, 646, 424);
    ctx.moveTo(612, 496);
    ctx.quadraticCurveTo(604, 540, 624, 582);
    ctx.stroke();

    ctx.restore();
  }

  private paintWildPlateaus(ctx: CanvasRenderingContext2D): void {
    // 1. Sub-Zone 3 (North Alpha Cliffs — high sculpted terracotta & kraft corrugated canyon mesa)
    this.paintSculptedMesa(
      ctx,
      [
        [726, 178],
        [988, 168],
        [1162, 182],
        [1174, 292],
        [1066, 314],
        [814, 312],
        [722, 272],
      ],
      '#E3BB8C',
      '#B86741',
      '#8D492A',
      28
    );

    // Tall back red-terracotta folded cardboard cliff crag behind Trigonix (matches 03_decimal_boulevard.jpg!)
    ctx.save();
    // Cast shadow onto top mesa
    ctx.beginPath();
    ctx.moveTo(978, 246);
    ctx.lineTo(1162, 254);
    ctx.lineTo(1148, 274);
    ctx.lineTo(956, 264);
    ctx.closePath();
    ctx.fillStyle = 'rgba(64, 30, 16, 0.24)';
    ctx.fill();

    // Left sunlit crag face
    ctx.beginPath();
    ctx.moveTo(988, 244);
    ctx.lineTo(1038, 162);
    ctx.lineTo(1110, 158);
    ctx.lineTo(1082, 248);
    ctx.closePath();
    ctx.fillStyle = '#D9865E';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Right shaded terracotta crag face
    ctx.beginPath();
    ctx.moveTo(1110, 158);
    ctx.lineTo(1156, 174);
    ctx.lineTo(1152, 250);
    ctx.lineTo(1082, 248);
    ctx.closePath();
    ctx.fillStyle = '#A85636';
    ctx.fill();
    ctx.stroke();

    // Top flat cardboard plateau cap
    ctx.beginPath();
    ctx.moveTo(1038, 162);
    ctx.lineTo(1078, 148);
    ctx.lineTo(1148, 154);
    ctx.lineTo(1156, 174);
    ctx.lineTo(1110, 158);
    ctx.closePath();
    ctx.fillStyle = '#E8A882';
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 2. Sub-Zone 2 (Middle Terrace Plateau — warm kraft sandstone ledge)
    this.paintSculptedMesa(
      ctx,
      [
        [716, 336],
        [960, 328],
        [1166, 344],
        [1176, 464],
        [1048, 480],
        [758, 474],
        [710, 428],
      ],
      '#DCBA8B',
      '#B57B48',
      '#8A5930',
      24
    );

    // 3. Sub-Zone 1 (South Entry Plateau — wide foreground terraced kraft & terracotta mesa)
    this.paintSculptedMesa(
      ctx,
      [
        [702, 502],
        [940, 492],
        [1168, 504],
        [1178, 632],
        [1044, 650],
        [754, 646],
        [698, 594],
      ],
      '#E5C596',
      '#C77E4D',
      '#985B34',
      20
    );

    // Pop-Up Faceted Origami Pine Trees, Folded Origami Cacti & Barrel Cacti across plateaus
    this.paintPaperTree(ctx, 762, 246, 0.84);
    this.paintPaperTree(ctx, 1118, 304, 0.90);
    this.paintPaperTree(ctx, 744, 412, 0.72);
    this.paintOrigamiCactus(ctx, 898, 466, 0.84);
    this.paintOrigamiCactus(ctx, 1126, 566, 1.02);
    this.paintBarrelCactus(ctx, 1086, 616, 0.92);
    this.paintBarrelCactus(ctx, 944, 630, 0.84);
    this.paintBarrelCactus(ctx, 766, 626, 0.76);
  }

  private paintSculptedMesa(
    ctx: CanvasRenderingContext2D,
    pts: ReadonlyArray<readonly [number, number]>,
    topColor: string,
    sideColor: string,
    darkSideColor: string,
    cliffH: number
  ): void {
    ctx.save();

    // 1. 45-degree cast shadow onto lower tier / page
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const px = pts[i][0] + 10;
      const py = pts[i][1] + cliffH + 7;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(46, 26, 12, 0.24)';
    ctx.fill();

    // 2. Layered corrugated cutaway cardboard skirt (bottom stratum)
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const px = pts[i][0];
      const py = pts[i][1] + cliffH;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = darkSideColor;
    ctx.fill();
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Mid stacked corrugated layer offset
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const px = pts[i][0];
      const py = pts[i][1] + cliffH * 0.52;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = sideColor;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Visible sinusoidal corrugated fluting lines along front cliff edge!
    // Front edge runs roughly along pts[3] -> pts[4] -> pts[5] -> pts[6]
    ctx.strokeStyle = 'rgba(38, 22, 10, 0.34)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let s = 3; s <= 5; s += 1) {
      const p0 = pts[s];
      const p1 = pts[s + 1];
      const dist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const steps = Math.max(4, Math.floor(dist / 10));
      for (let k = 1; k < steps; k += 1) {
        const t = k / steps;
        const fx = p0[0] + (p1[0] - p0[0]) * t;
        const fy = p0[1] + (p1[1] - p0[1]) * t;
        ctx.moveTo(fx, fy + 3);
        ctx.lineTo(fx, fy + cliffH - 2);
      }
    }
    ctx.stroke();

    // 3. Top walkable cardboard plateau plane
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const px = pts[i][0];
      const py = pts[i][1];
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = topColor;
    ctx.fill();
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Subtle sunlit bevel highlight along upper-left rim
    ctx.strokeStyle = 'rgba(255, 248, 232, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pts[0][0] + 4, pts[0][1] + 2);
    ctx.lineTo(pts[1][0], pts[1][1] + 2);
    ctx.lineTo(pts[2][0] - 4, pts[2][1] + 2);
    ctx.stroke();

    ctx.restore();
  }

  private paintPlazaFencesAndTrees(ctx: CanvasRenderingContext2D): void {
    // Left perimeter pop-up faceted origami trees
    this.paintPaperTree(ctx, 122, 566, 0.96);
    this.paintPaperTree(ctx, 146, 424, 0.84);
    this.paintPaperTree(ctx, 528, 304, 0.80);

    // Miniature wooden picket fences framing front plaza edge
    this.paintPicketFence(ctx, 114, 628, 96);
    this.paintPicketFence(ctx, 362, 636, 152);

    // 3D Cardboard Park Benches
    this.paintCardboardBench(ctx, 152, 608);
    this.paintCardboardBench(ctx, 408, 622);

    // Cast-Iron Streetlamps (matches 03_decimal_boulevard.jpg!)
    this.paintStreetlamp(ctx, 272, 412);
    this.paintStreetlamp(ctx, 396, 540);
  }

  private paintStreetlamp(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);

    // 45-degree cast ground shadow
    ctx.strokeStyle = 'rgba(27, 22, 16, 0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(22, 10);
    ctx.stroke();

    // Cast-iron plinth base
    ctx.fillStyle = '#2F3338';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.fillRect(-5, -7, 10, 7);
    ctx.strokeRect(-5, -7, 10, 7);

    // Fluted lamp pole
    ctx.fillRect(-2, -46, 4, 40);
    ctx.strokeRect(-2, -46, 4, 40);

    // Warm lantern glow halo
    ctx.beginPath();
    ctx.arc(0, -52, 11, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 232, 150, 0.28)';
    ctx.fill();

    // Lantern glass housing
    ctx.beginPath();
    ctx.moveTo(-5, -46);
    ctx.lineTo(-7, -56);
    ctx.lineTo(7, -56);
    ctx.lineTo(5, -46);
    ctx.closePath();
    ctx.fillStyle = '#FFF7D6';
    ctx.fill();
    ctx.stroke();

    // Lantern peaked iron cap
    ctx.beginPath();
    ctx.moveTo(-8, -56);
    ctx.lineTo(0, -63);
    ctx.lineTo(8, -56);
    ctx.closePath();
    ctx.fillStyle = '#262A2F';
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private paintBarrelCactus(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    ctx.beginPath();
    ctx.ellipse(3, 2, 15, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(38, 24, 10, 0.22)';
    ctx.fill();

    // Faceted origami barrel cactus petals
    const ribs = [
      [-13, -12, -5, -22, 0, 0, '#5B8F4C'],
      [-5, -22, 5, -22, 0, 0, '#7AAE62'],
      [5, -22, 13, -12, 0, 0, '#46743A'],
    ] as const;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    for (let i = 0; i < ribs.length; i += 1) {
      ctx.beginPath();
      ctx.moveTo(ribs[i][4], ribs[i][5]);
      ctx.lineTo(ribs[i][0], ribs[i][1]);
      ctx.lineTo(ribs[i][2], ribs[i][3]);
      ctx.closePath();
      ctx.fillStyle = ribs[i][6];
      ctx.fill();
      ctx.stroke();
    }

    // Tiny golden origami blossom cap
    ctx.beginPath();
    ctx.arc(0, -21, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = MUSTARD;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private paintPicketFence(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number
  ): void {
    ctx.save();
    ctx.fillStyle = KRAFT_LIGHT;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.fillRect(x, y - 14, width, 5);
    ctx.strokeRect(x, y - 14, width, 5);
    for (let px = x; px <= x + width - 8; px += 14) {
      ctx.beginPath();
      ctx.moveTo(px, y);
      ctx.lineTo(px, y - 22);
      ctx.lineTo(px + 4, y - 28);
      ctx.lineTo(px + 8, y - 22);
      ctx.lineTo(px + 8, y);
      ctx.closePath();
      ctx.fillStyle = BEECH;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private paintCardboardBench(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.fillStyle = KRAFT_DARK;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.fillRect(x - 18, y - 18, 36, 10);
    ctx.strokeRect(x - 18, y - 18, 36, 10);
    ctx.fillStyle = KRAFT_LIGHT;
    ctx.fillRect(x - 20, y - 8, 40, 7);
    ctx.strokeRect(x - 20, y - 8, 40, 7);
    ctx.restore();
  }

  private paintPaperTree(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // 45-degree cast ground shadow
    ctx.beginPath();
    ctx.ellipse(9, 2, 22, 6.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(38, 24, 10, 0.22)';
    ctx.fill();

    // 2-tone folded cardstock trunk
    ctx.fillStyle = '#8F5E39';
    ctx.fillRect(-6, -24, 6, 24);
    ctx.fillStyle = '#684326';
    ctx.fillRect(0, -24, 6, 24);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(-6, -24, 12, 24);

    // Faceted low-poly origami crown
    ctx.beginPath();
    ctx.moveTo(0, -78);
    ctx.lineTo(-28, -42);
    ctx.lineTo(-14, -18);
    ctx.lineTo(14, -18);
    ctx.lineTo(28, -42);
    ctx.closePath();
    ctx.fillStyle = '#7AA65B';
    ctx.fill();
    ctx.stroke();

    // Sunlit top-left crease facet
    ctx.beginPath();
    ctx.moveTo(0, -78);
    ctx.lineTo(-28, -42);
    ctx.lineTo(-2, -34);
    ctx.closePath();
    ctx.fillStyle = '#A6CA7D';
    ctx.fill();
    ctx.stroke();

    // Shaded right facet
    ctx.beginPath();
    ctx.moveTo(0, -78);
    ctx.lineTo(28, -42);
    ctx.lineTo(14, -18);
    ctx.lineTo(-2, -34);
    ctx.closePath();
    ctx.fillStyle = '#4E7A3E';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private paintOrigamiCactus(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Ground cast shadow
    ctx.beginPath();
    ctx.ellipse(6, 2, 16, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(38, 24, 10, 0.22)';
    ctx.fill();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.7;

    // Left folded arm
    drawRoundedRect(ctx, -22, -34, 14, 9, 4);
    ctx.fillStyle = '#538F57';
    ctx.fill();
    ctx.stroke();
    drawRoundedRect(ctx, -22, -45, 9, 19, 4);
    ctx.fillStyle = '#6EA868';
    ctx.fill();
    ctx.stroke();

    // Right folded arm
    drawRoundedRect(ctx, 8, -28, 14, 9, 4);
    ctx.fillStyle = '#3E7244';
    ctx.fill();
    ctx.stroke();
    drawRoundedRect(ctx, 13, -39, 9, 19, 4);
    ctx.fillStyle = '#4B8250';
    ctx.fill();
    ctx.stroke();

    // Main fluted column (lit left half + shaded right half)
    drawRoundedRect(ctx, -8, -48, 16, 48, 6);
    ctx.fillStyle = '#6EA868';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#467B4B';
    ctx.fillRect(0, -48, 10, 48);
    ctx.restore();
    drawRoundedRect(ctx, -8, -48, 16, 48, 6);
    ctx.stroke();

    // Center fold ridge line
    ctx.strokeStyle = 'rgba(27, 27, 27, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -45);
    ctx.lineTo(0, -2);
    ctx.stroke();
    ctx.restore();
  }

  private renderRiverShimmer(ctx: CanvasRenderingContext2D, timeSec: number): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i += 1) {
      const y = 170 + ((i * 84 + timeSec * 22) % 480);
      const x = 632 + Math.sin(y * 0.015) * 16;
      ctx.beginPath();
      ctx.moveTo(x - 10, y);
      ctx.quadraticCurveTo(x, y - 4, x + 10, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderPlazaArchitecture(
    ctx: CanvasRenderingContext2D,
    state: OverworldState,
    timeSec: number
  ): void {
    // 1. TENS ROWHOUSE (3D 10-window gabled cardboard townhouse — comfortably within y >= 150!)
    this.drawTensRowhouse(ctx, 246, 332);

    // 2. HUNDREDS CLOCKHALL (Architect Una Studio at x: 0.31, y: 0.36 — spire & label safely below top HUD!)
    this.drawHundredsClockhall(
      ctx,
      0.31 * STAGE_W,
      0.36 * STAGE_H,
      state.nearbyStationId === 'architect_studio',
      state.architectDefeated,
      timeSec
    );

    // 3. DRAFTING TUBE (Looseleaf Drafts at x: 0.14, y: 0.45)
    this.drawDraftingTube(
      ctx,
      0.14 * STAGE_W,
      0.45 * STAGE_H,
      state.nearbyStationId === 'drafting_tube'
    );

    // 4. GACHAPON PART SHOP (x: 0.25, y: 0.57)
    this.drawGachaponShop(
      ctx,
      0.25 * STAGE_W,
      0.57 * STAGE_H,
      state.nearbyStationId === 'gachapon_shop',
      timeSec
    );

    // 5. ONES KIOSK (3D 1-window striped awning booth — foreground left landmark!)
    this.drawOnesKiosk(ctx, 196, 568);

    // 6. ORIGAMI PRESS STATION (x: 0.36, y: 0.67)
    this.drawOrigamiPress(
      ctx,
      0.36 * STAGE_W,
      0.67 * STAGE_H,
      state.nearbyStationId === 'origami_press',
      timeSec
    );
  }

  private drawTensRowhouse(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round';

    // 45-degree cast ground shadow onto plaza
    ctx.beginPath();
    ctx.moveTo(-36, 0);
    ctx.lineTo(44, 0);
    ctx.lineTo(74, 18);
    ctx.lineTo(-4, 18);
    ctx.closePath();
    ctx.fillStyle = 'rgba(38, 24, 10, 0.22)';
    ctx.fill();

    // Extruded shaded left 3D side wall (matching 03_decimal_boulevard.jpg 2.5D perspective!)
    ctx.beginPath();
    ctx.moveTo(-54, -10);
    ctx.lineTo(-36, 0);
    ctx.lineTo(-36, -114);
    ctx.lineTo(-54, -124);
    ctx.closePath();
    ctx.fillStyle = '#B88F64';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Side wall mini windows
    ctx.fillStyle = '#4A3524';
    for (let r = 0; r < 3; r += 1) {
      ctx.beginPath();
      ctx.moveTo(-48, -104 + r * 28);
      ctx.lineTo(-41, -100 + r * 28);
      ctx.lineTo(-41, -88 + r * 28);
      ctx.lineTo(-48, -92 + r * 28);
      ctx.closePath();
      ctx.fill();
    }

    // Main sunlit balsa front facade
    ctx.fillStyle = '#DFBC90';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.fillRect(-36, -114, 74, 114);
    ctx.strokeRect(-36, -114, 74, 114);

    // Pitched 3D gable roof + left shaded roof slope + chimney
    ctx.beginPath();
    ctx.moveTo(-58, -122);
    ctx.lineTo(-16, -152);
    ctx.lineTo(1, -142);
    ctx.lineTo(-40, -112);
    ctx.closePath();
    ctx.fillStyle = '#A0744B';
    ctx.fill();
    ctx.stroke();

    // Miniature cardboard chimney on roof ridge
    ctx.fillStyle = '#C99E72';
    ctx.fillRect(-26, -158, 12, 16);
    ctx.strokeRect(-26, -158, 12, 16);
    ctx.fillStyle = '#9C7148';
    ctx.fillRect(-28, -160, 16, 4);
    ctx.strokeRect(-28, -160, 16, 4);

    // Front pitched gable triangle
    ctx.beginPath();
    ctx.moveTo(-40, -112);
    ctx.lineTo(1, -142);
    ctx.lineTo(42, -112);
    ctx.closePath();
    ctx.fillStyle = '#C99F72';
    ctx.fill();
    ctx.stroke();

    // 10 crisp recessed shadowed windows (5 rows x 2 cols = 10!)
    for (let r = 0; r < 5; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        const wx = -26 + c * 32;
        const wy = -106 + r * 17;
        // Deep shadowed window recess
        ctx.fillStyle = '#3F2D1E';
        ctx.fillRect(wx, wy, 20, 11.5);
        // Subtle warm glass reflection & cross mullion
        ctx.fillStyle = 'rgba(255, 240, 205, 0.16)';
        ctx.fillRect(wx + 2, wy + 2, 7, 4);
        ctx.strokeStyle = '#9E7852';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(wx + 10, wy);
        ctx.lineTo(wx + 10, wy + 11.5);
        ctx.stroke();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.3;
        ctx.strokeRect(wx, wy, 20, 11.5);
        // Sill ledge
        ctx.fillStyle = BEECH;
        ctx.fillRect(wx - 1.5, wy + 11.5, 23, 2.2);
      }
    }

    // Ground-floor red-and-cream striped awning
    for (let s = 0; s < 6; s += 1) {
      ctx.fillStyle = s % 2 === 0 ? SCARLET : IVORY;
      ctx.fillRect(-28 + s * 9.5, -19, 9.5, 9);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(-28 + s * 9.5, -19, 9.5, 9);
    }

    // Archival nameplate neatly to upper-left with pointer tick (zero overlap with HUD or Clockhall!)
    this.drawStationSign(ctx, -68, -116, 'TENS ROWHOUSE', false, 'right');
    ctx.restore();
  }

  private drawHundredsClockhall(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    highlighted: boolean,
    defeated: boolean,
    timeSec: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round';

    // 45-degree cast ground shadow onto plaza
    ctx.beginPath();
    ctx.moveTo(-66, 0);
    ctx.lineTo(68, 0);
    ctx.lineTo(104, 18);
    ctx.lineTo(-34, 18);
    ctx.closePath();
    ctx.fillStyle = 'rgba(38, 24, 10, 0.24)';
    ctx.fill();

    // Extruded right 3D shaded wing thickness
    ctx.beginPath();
    ctx.moveTo(68, 0);
    ctx.lineTo(80, -8);
    ctx.lineTo(80, -82);
    ctx.lineTo(68, -74);
    ctx.closePath();
    ctx.fillStyle = '#9D734A';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Main grand hall layered cardboard body (twin side wings + central hall)
    ctx.fillStyle = '#DFBC90';
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.lineWidth = highlighted ? 2.8 : 2;
    ctx.fillRect(-68, -74, 136, 74);
    ctx.strokeRect(-68, -74, 136, 74);

    // Twin side pitched gable turrets
    for (let side = -1; side <= 1; side += 2) {
      const gx = side * 48;
      ctx.beginPath();
      ctx.moveTo(gx - 20, -74);
      ctx.lineTo(gx, -104);
      ctx.lineTo(gx + 20, -74);
      ctx.closePath();
      ctx.fillStyle = '#C49A6E';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Tiny turret pinnacle finial
      ctx.beginPath();
      ctx.moveTo(gx, -104);
      ctx.lineTo(gx, -112);
      ctx.stroke();
    }

    // 10x10 architectural window grid (5x10 on left wing + 5x10 on right wing = 100 panes!)
    ctx.fillStyle = '#5B3D22';
    for (let gx = 0; gx < 5; gx += 1) {
      for (let gy = 0; gy < 10; gy += 1) {
        ctx.fillRect(-62 + gx * 6.5, -67 + gy * 6, 4.2, 3.8);
        ctx.fillRect(32 + gx * 6.5, -67 + gy * 6, 4.2, 3.8);
      }
    }

    // Central raised gable facade
    ctx.beginPath();
    ctx.moveTo(-36, -74);
    ctx.lineTo(0, -106);
    ctx.lineTo(36, -74);
    ctx.lineTo(36, 0);
    ctx.lineTo(-36, 0);
    ctx.closePath();
    ctx.fillStyle = '#E7C89E';
    ctx.fill();
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.lineWidth = highlighted ? 2.4 : 1.9;
    ctx.stroke();

    // Tall central bell-turret & pyramidal spire (top reaches y - 144 = 144px, cleanly below top HUD!)
    ctx.fillStyle = '#CFA578';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.fillRect(-16, -124, 32, 32);
    ctx.strokeRect(-16, -124, 32, 32);

    // Mini upper belfry clock dial
    ctx.beginPath();
    ctx.arc(0, -110, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = IVORY;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Pyramidal spire roof (lit left + shaded right facet)
    ctx.beginPath();
    ctx.moveTo(-20, -124);
    ctx.lineTo(0, -148);
    ctx.lineTo(0, -124);
    ctx.closePath();
    ctx.fillStyle = '#B88A5E';
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -148);
    ctx.lineTo(20, -124);
    ctx.lineTo(0, -124);
    ctx.closePath();
    ctx.fillStyle = '#8C623B';
    ctx.fill();
    ctx.stroke();

    // Ornate round brass main clock face with tick marks & live ticking hands
    ctx.beginPath();
    ctx.arc(0, -64, 20, 0, Math.PI * 2);
    ctx.fillStyle = MUSTARD;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, -64, 16.5, 0, Math.PI * 2);
    ctx.fillStyle = IVORY;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 12 crisp clock dial tick marks
    ctx.strokeStyle = '#3E2B19';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let h = 0; h < 12; h += 1) {
      const a = (h / 12) * Math.PI * 2;
      const rIn = h % 3 === 0 ? 11.5 : 13;
      ctx.moveTo(Math.cos(a) * rIn, -64 + Math.sin(a) * rIn);
      ctx.lineTo(Math.cos(a) * 15, -64 + Math.sin(a) * 15);
    }
    ctx.stroke();

    const minAng = timeSec * 0.45 - Math.PI * 0.5;
    const hrAng = timeSec * 0.08 - Math.PI * 0.25;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.lineTo(Math.cos(minAng) * 12.5, -64 + Math.sin(minAng) * 12.5);
    ctx.moveTo(0, -64);
    ctx.lineTo(Math.cos(hrAng) * 8.5, -64 + Math.sin(hrAng) * 8.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -64, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = MUSTARD;
    ctx.fill();

    // Arched grand double doors & carved ribbon arch
    ctx.fillStyle = '#5A3C22';
    drawRoundedRect(ctx, -15, -34, 30, 34, 11);
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(0, 0);
    ctx.stroke();

    // Archival nameplate neatly to upper-right of the spire (y = 172px, matching 03_decimal_boulevard.jpg!)
    this.drawStationSign(
      ctx,
      78,
      -122,
      defeated ? 'CLOCKHALL ✓ CLEARED' : 'HUNDREDS CLOCKHALL',
      highlighted,
      'left'
    );
    ctx.restore();
  }

  private drawDraftingTube(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    highlighted: boolean
  ): void {
    ctx.save();
    ctx.translate(x, y);

    // 45-degree cast shadow
    ctx.beginPath();
    ctx.ellipse(8, 5, 30, 10, 0.12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(38, 24, 10, 0.24)';
    ctx.fill();

    // Rolled cobalt & sky-blue blueprints sticking out the top with spiral roll ends!
    ctx.save();
    ctx.rotate(-0.14);
    ctx.fillStyle = '#1D4ED8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.7;
    drawRoundedRect(ctx, -15, -68, 15, 38, 4);
    ctx.fill();
    ctx.stroke();
    // Blueprint top spiral ellipse
    ctx.beginPath();
    ctx.ellipse(-7.5, -66, 7, 3, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#DBEAFE';
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#38BDF8';
    drawRoundedRect(ctx, 0, -64, 14, 36, 4);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(7, -62, 6.5, 2.8, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#E0F2FE';
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Cylindrical kraft cardboard tube with 3D curved shading
    const cylGrad = ctx.createLinearGradient(-22, 0, 22, 0);
    cylGrad.addColorStop(0, '#DFBC90');
    cylGrad.addColorStop(0.45, '#C89F72');
    cylGrad.addColorStop(1, '#966F48');
    ctx.fillStyle = cylGrad;
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.lineWidth = highlighted ? 2.8 : 1.9;
    drawRoundedRect(ctx, -22, -46, 44, 50, 8);
    ctx.fill();
    ctx.stroke();

    // Top cylinder rim ellipse
    ctx.beginPath();
    ctx.ellipse(0, -43, 21, 5.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#7C5736';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Brass strap band & buckle
    ctx.fillStyle = MUSTARD;
    ctx.fillRect(-22, -26, 44, 8.5);
    ctx.strokeRect(-22, -26, 44, 8.5);

    this.drawStationSign(ctx, 0, -82, 'DRAFTING TUBE', highlighted, 'down');
    ctx.restore();
  }

  private drawGachaponShop(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    highlighted: boolean,
    timeSec: number
  ): void {
    ctx.save();
    ctx.translate(x, y);

    // 45-degree cast shadow
    ctx.beginPath();
    ctx.ellipse(8, 6, 38, 12, 0.08, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(38, 24, 10, 0.24)';
    ctx.fill();

    // Extruded shaded right side of wooden pedestal
    ctx.beginPath();
    ctx.moveTo(26, -34);
    ctx.lineTo(36, -40);
    ctx.lineTo(36, -2);
    ctx.lineTo(26, 4);
    ctx.closePath();
    ctx.fillStyle = '#B8832E';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Wooden pedestal front face
    drawRoundedRect(ctx, -28, -36, 56, 40, 5);
    ctx.fillStyle = '#E8B24B';
    ctx.fill();
    ctx.lineWidth = highlighted ? 2.8 : 1.9;
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.stroke();

    // Recessed prize chute & brass coin dial
    ctx.fillStyle = '#4A331D';
    drawRoundedRect(ctx, -22, -16, 14, 14, 3);
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(8, -18, 9, 0, Math.PI * 2);
    ctx.fillStyle = IVORY;
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.stroke();
    const crankAng = Math.sin(timeSec * 1.4) * 0.35;
    ctx.beginPath();
    ctx.moveTo(8 - 6 * Math.cos(crankAng), -18 - 6 * Math.sin(crankAng));
    ctx.lineTo(8 + 6 * Math.cos(crankAng), -18 + 6 * Math.sin(crankAng));
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Pedestal collar ring
    ctx.fillStyle = '#C69236';
    ctx.fillRect(-20, -42, 40, 7);
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-20, -42, 40, 7);

    // Translucent curved glass globe dome
    const glassGrad = ctx.createRadialGradient(-9, -74, 4, 0, -64, 30);
    glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.90)');
    glassGrad.addColorStop(0.65, 'rgba(232, 242, 250, 0.68)');
    glassGrad.addColorStop(1, 'rgba(176, 198, 218, 0.72)');
    ctx.beginPath();
    ctx.arc(0, -64, 28, 0, Math.PI * 2);
    ctx.fillStyle = glassGrad;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Colorful glossy Bauhaus spheres packed inside the glass dome
    for (let i = 0; i < GACHAPON_CAPSULES.length; i += 1) {
      const cx = GACHAPON_CAPSULES[i][0];
      const cy = GACHAPON_CAPSULES[i][1];
      ctx.beginPath();
      ctx.arc(cx, cy, 6.8, 0, Math.PI * 2);
      ctx.fillStyle = GACHAPON_CAPSULES[i][2];
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // Tiny sphere highlight dot
      ctx.beginPath();
      ctx.arc(cx - 2.2, cy - 2.2, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fill();
    }

    // Crisp curved white specular highlight arc across glass dome
    ctx.beginPath();
    ctx.arc(-5, -69, 18, Math.PI * 1.08, Math.PI * 1.54);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Brass globe cap finial
    ctx.fillStyle = MUSTARD;
    drawRoundedRect(ctx, -12, -96, 24, 6, 3);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = INK;
    ctx.stroke();

    this.drawStationSign(ctx, 48, -94, 'GACHAPON PART SHOP', highlighted, 'left');
    ctx.restore();
  }

  private drawOnesKiosk(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round';

    // 45-degree cast ground shadow
    ctx.beginPath();
    ctx.moveTo(-36, 0);
    ctx.lineTo(38, 0);
    ctx.lineTo(66, 16);
    ctx.lineTo(-10, 16);
    ctx.closePath();
    ctx.fillStyle = 'rgba(38, 24, 10, 0.24)';
    ctx.fill();

    // Extruded shaded left 3D side wall
    ctx.beginPath();
    ctx.moveTo(-52, -10);
    ctx.lineTo(-36, 0);
    ctx.lineTo(-36, -58);
    ctx.lineTo(-52, -68);
    ctx.closePath();
    ctx.fillStyle = '#A87E52';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Side wall small display window
    ctx.beginPath();
    ctx.moveTo(-47, -50);
    ctx.lineTo(-40, -46);
    ctx.lineTo(-40, -28);
    ctx.lineTo(-47, -32);
    ctx.closePath();
    ctx.fillStyle = '#3D2B1F';
    ctx.fill();
    ctx.stroke();

    // Front balsa booth facade
    ctx.fillStyle = '#D8B184';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.fillRect(-36, -58, 72, 58);
    ctx.strokeRect(-36, -58, 72, 58);

    // Recessed single wide counter window (models "1"!) + balsa serving ledge
    ctx.fillStyle = '#3B281B';
    ctx.fillRect(-26, -46, 52, 24);
    ctx.strokeRect(-26, -46, 52, 24);
    ctx.fillStyle = BEECH;
    ctx.fillRect(-30, -23, 60, 5);
    ctx.strokeRect(-30, -23, 60, 5);

    // Angled red-and-cream striped canvas awning with cast shadow
    ctx.fillStyle = 'rgba(27, 18, 10, 0.24)';
    ctx.fillRect(-36, -46, 74, 6);
    for (let s = 0; s < 6; s += 1) {
      const sx = -40 + s * 13.6;
      ctx.fillStyle = s % 2 === 0 ? SCARLET : IVORY;
      ctx.beginPath();
      ctx.moveTo(sx + 2, -62);
      ctx.lineTo(sx + 15.6, -62);
      ctx.lineTo(sx + 13.6, -47);
      ctx.lineTo(sx, -47);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // Sloped booth roof top
    ctx.beginPath();
    ctx.moveTo(-54, -68);
    ctx.lineTo(24, -68);
    ctx.lineTo(38, -60);
    ctx.lineTo(-38, -60);
    ctx.closePath();
    ctx.fillStyle = '#C99F72';
    ctx.fill();
    ctx.stroke();

    // Circular wooden "(1)" rooftop medallion plaque
    ctx.beginPath();
    ctx.arc(0, -78, 13.5, 0, Math.PI * 2);
    ctx.fillStyle = BEECH;
    ctx.fill();
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1', 0, -77.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    this.drawStationSign(ctx, 0, -104, 'ONES KIOSK', false, 'down');
    ctx.restore();
  }

  private drawOrigamiPress(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    highlighted: boolean,
    timeSec: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round';

    // Warm golden healing ready-glow underneath press
    const pulse = 0.24 + Math.sin(timeSec * 3.0) * 0.08;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.ellipse(2, -4, 52, 22, 0, 0, Math.PI * 2);
    ctx.fillStyle = MUSTARD;
    ctx.fill();
    ctx.restore();

    // Cast shadow
    ctx.beginPath();
    ctx.ellipse(8, 5, 40, 12, 0.08, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(38, 24, 10, 0.22)';
    ctx.fill();

    // 3D Base plinth (extruded right side + front)
    ctx.beginPath();
    ctx.moveTo(32, -24);
    ctx.lineTo(42, -30);
    ctx.lineTo(42, -4);
    ctx.lineTo(32, 2);
    ctx.closePath();
    ctx.fillStyle = '#9D734A';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.fillStyle = '#CDA376';
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.lineWidth = highlighted ? 2.8 : 1.9;
    ctx.fillRect(-32, -24, 64, 26);
    ctx.strokeRect(-32, -24, 64, 26);

    // Stacked ivory archival cardstock sheets resting on the press bed!
    for (let s = 0; s < 3; s += 1) {
      ctx.fillStyle = s === 2 ? IVORY : '#EBE2CE';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.fillRect(-20, -29 - s * 3.5, 40, 4);
      ctx.strokeRect(-20, -29 - s * 3.5, 40, 4);
    }

    // Twin upright wooden press columns + heavy crossbeam
    ctx.fillStyle = '#E5C697';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.fillRect(-26, -68, 10, 44);
    ctx.strokeRect(-26, -68, 10, 44);
    ctx.fillRect(16, -68, 10, 44);
    ctx.strokeRect(16, -68, 10, 44);
    ctx.fillRect(-31, -74, 62, 11);
    ctx.strokeRect(-31, -74, 62, 11);

    // Animated vertical threaded golden screw rod + crossbar T-handle
    const pressY = -44 + Math.sin(timeSec * 2.4) * 3.5;
    ctx.fillStyle = MUSTARD;
    ctx.fillRect(-4.5, -88, 9, 44);
    ctx.strokeRect(-4.5, -88, 9, 44);

    // Crisp helical screw thread lines
    ctx.strokeStyle = '#6E4C1B';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let ty = -84; ty <= -48; ty += 5) {
      ctx.moveTo(-4, ty);
      ctx.lineTo(4, ty + 2.5);
    }
    ctx.stroke();

    // T-handle crossbar with wooden end knobs
    ctx.fillStyle = '#D8AE68';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.7;
    ctx.fillRect(-22, -90, 44, 6.5);
    ctx.strokeRect(-22, -90, 44, 6.5);
    ctx.beginPath();
    ctx.arc(-23, -86.8, 4.2, 0, Math.PI * 2);
    ctx.arc(23, -86.8, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#B8843E';
    ctx.fill();
    ctx.stroke();

    // Heavy wooden press platen
    ctx.fillStyle = IVORY;
    ctx.fillRect(-18, pressY, 36, 7.5);
    ctx.strokeRect(-18, pressY, 36, 7.5);

    this.drawStationSign(ctx, 22, -108, 'ORIGAMI PRESS STATION', highlighted, 'down');
    ctx.restore();
  }

  private drawStationSign(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    label: string,
    highlighted: boolean,
    pointerDir: 'none' | 'down' | 'left' | 'right' = 'down'
  ): void {
    ctx.save();
    ctx.font = 'bold 10.5px "DIN Alternate", "Bahnschrift", sans-serif';
    const w = ctx.measureText(label).width + 18;
    const h = 21;
    const rx = x - w * 0.5;
    const ry = y - h * 0.5;

    // Soft drop shadow
    drawRoundedRect(ctx, rx + 2, ry + 2.5, w, h, 5.5);
    ctx.fillStyle = 'rgba(27, 22, 16, 0.24)';
    ctx.fill();

    // Archival white-bordered card pill (matching 03_decimal_boulevard.jpg!)
    drawRoundedRect(ctx, rx, ry, w, h, 5.5);
    ctx.fillStyle = highlighted ? ORANGE : '#FCF8EE';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = highlighted ? INK : '#5A4A38';
    ctx.stroke();

    // Subtle directional pointer tick
    if (pointerDir !== 'none') {
      ctx.beginPath();
      if (pointerDir === 'down') {
        ctx.moveTo(x - 4.5, ry + h - 0.5);
        ctx.lineTo(x, ry + h + 5);
        ctx.lineTo(x + 4.5, ry + h - 0.5);
      } else if (pointerDir === 'left') {
        ctx.moveTo(rx + 0.5, y - 4);
        ctx.lineTo(rx - 5.5, y);
        ctx.lineTo(rx + 0.5, y + 4);
      } else if (pointerDir === 'right') {
        ctx.moveTo(rx + w - 0.5, y - 4);
        ctx.lineTo(rx + w + 5.5, y);
        ctx.lineTo(rx + w - 0.5, y + 4);
      }
      ctx.closePath();
      ctx.fillStyle = highlighted ? ORANGE : '#FCF8EE';
      ctx.fill();
      ctx.strokeStyle = highlighted ? INK : '#5A4A38';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    ctx.fillStyle = highlighted ? '#FFFFFF' : INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + 0.5);
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private renderRulerBridge(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    centerY: number,
    unfoldProgress: number,
    highlighted: boolean,
    _label: string,
    timeSec: number
  ): void {
    const p = Math.max(0, Math.min(1, unfoldProgress));
    const bridgeW = 172;
    const bridgeH = 34;

    ctx.save();
    ctx.translate(centerX, centerY);

    if (p < 0.08) {
      // Folded vertically upright on the left riverbank waiting to Make-10!
      const sway = Math.sin(timeSec * 2.4) * 0.025;
      ctx.save();
      ctx.translate(-bridgeW * 0.44, 0);
      ctx.rotate(sway);

      // Cast shadow onto riverbank
      ctx.fillStyle = 'rgba(20, 18, 12, 0.24)';
      ctx.fillRect(-10, -80, 28, 86);

      // Upright wooden folded carpenter ruler
      ctx.fillStyle = '#F2C94C';
      ctx.strokeStyle = highlighted ? ORANGE : INK;
      ctx.lineWidth = highlighted ? 2.8 : 2;
      ctx.fillRect(-14, -84, 28, 86);
      ctx.strokeRect(-14, -84, 28, 86);

      // Side wood thickness bevel
      ctx.fillStyle = '#C99728';
      ctx.fillRect(10, -84, 4, 86);

      // Vertical ticks 1..5 visible on folded half
      ctx.fillStyle = INK;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.1;
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      for (let n = 1; n <= 5; n += 1) {
        const ty = -10 - (n - 1) * 15;
        ctx.beginPath();
        ctx.moveTo(-14, ty - 5);
        ctx.lineTo(-6, ty - 5);
        ctx.stroke();
        ctx.fillText(String(n), 2, ty);
      }
      ctx.restore();

      // Compact archival "MAKE 10 TO UNFOLD" badge over the river gap
      const badgeW = 146;
      const badgeH = 24;
      drawRoundedRect(ctx, -badgeW * 0.5 + 2, -badgeH * 0.5 + 2.5, badgeW, badgeH, 6);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
      ctx.fill();

      drawRoundedRect(ctx, -badgeW * 0.5, -badgeH * 0.5, badgeW, badgeH, 6);
      ctx.fillStyle = highlighted ? ORANGE : '#FCF8EE';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = INK;
      ctx.stroke();

      ctx.fillStyle = highlighted ? '#FFFFFF' : SCARLET;
      ctx.font = 'bold 10.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MAKE 10 TO UNFOLD', 0, 0.5);
    } else {
      // Smoothly unfolding flat across the river showing crisp 1..10 carpenter-ruler markings!
      const spanW = bridgeW * (0.28 + 0.72 * p);
      const startX = -bridgeW * 0.5;
      const tilt = (1 - p) * -0.45 - 0.08;

      ctx.save();
      ctx.translate(startX, 0);
      ctx.rotate(tilt);

      // Crisp cast shadow across the cut-paper water strata below
      ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
      ctx.fillRect(3, -bridgeH * 0.5 + 8, spanW, bridgeH);

      // Yellow wooden carpenter-ruler top plank
      const rulerGrad = ctx.createLinearGradient(0, -bridgeH * 0.5, 0, bridgeH * 0.5);
      rulerGrad.addColorStop(0, '#F7D768');
      rulerGrad.addColorStop(0.75, '#EAB93E');
      rulerGrad.addColorStop(1, '#C99628');
      ctx.fillStyle = rulerGrad;
      ctx.fillRect(0, -bridgeH * 0.5, spanW, bridgeH);

      // Front wooden plank thickness edge
      ctx.fillStyle = '#B88422';
      ctx.fillRect(0, bridgeH * 0.5 - 4.5, spanW, 4.5);

      ctx.strokeStyle = highlighted ? ORANGE : INK;
      ctx.lineWidth = highlighted ? 2.6 : 2;
      ctx.strokeRect(0, -bridgeH * 0.5, spanW, bridgeH);

      // Millimeter / half-cm hash marks & bold 1..10 numerals
      const step = spanW / 10;
      ctx.strokeStyle = INK;
      ctx.fillStyle = INK;
      ctx.font = 'bold 11.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let n = 1; n <= 10; n += 1) {
        const xRight = n * step;
        const xMid = (n - 0.5) * step;
        // Major tick
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(xRight, -bridgeH * 0.5);
        ctx.lineTo(xRight, -bridgeH * 0.5 + 8);
        // Half tick
        ctx.moveTo(xMid, -bridgeH * 0.5);
        ctx.lineTo(xMid, -bridgeH * 0.5 + 4.5);
        ctx.stroke();
        if (p > 0.55) {
          ctx.fillText(String(n), xMid, 2.5);
        }
      }

      // Central antique-brass carpenter ruler fold-hinge rivet at "5|6"
      ctx.beginPath();
      ctx.arc(spanW * 0.5, -2, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#B88934';
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = INK;
      ctx.stroke();

      ctx.restore();
    }

    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private renderWildSpawns(
    ctx: CanvasRenderingContext2D,
    state: OverworldState,
    timeSec: number
  ): void {
    for (let i = 0; i < state.spawns.length; i += 1) {
      const sp = state.spawns[i];
      const bp = FIGURA_BY_ID[sp.blueprintId];

      if (sp.defeated) {
        // Neat folded-origami completion stamp where the wild Figura once stood
        const sx = sp.x * STAGE_W;
        const sy = sp.y * STAGE_H;
        ctx.save();
        ctx.translate(sx, sy - 8);
        drawRoundedRect(ctx, -28, -12, 56, 20, 4);
        ctx.fillStyle = 'rgba(250, 247, 240, 0.85)';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#2D936C';
        ctx.stroke();
        ctx.fillStyle = '#2D936C';
        ctx.font = 'bold 9.5px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('FOLDED ✓', 0, -2);
        ctx.restore();
        continue;
      }

      this.computeSpawnNormPos(sp, timeSec, this.scratchPos);
      const sx = this.scratchPos.x * STAGE_W;
      const sy = this.scratchPos.y * STAGE_H;
      const velX = -Math.sin(timeSec * 1.05 + sp.phase);
      const facing: 1 | -1 = velX >= 0 ? 1 : -1;
      const isNearby = state.nearbyWildId === sp.id;

      // Nearby encounter target ring
      if (isNearby) {
        const pulse = 1 + Math.sin(timeSec * 6) * 0.08;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(sx, sy + 2, 34 * pulse, 11 * pulse, 0, 0, Math.PI * 2);
        ctx.strokeStyle = ORANGE;
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.restore();
      }

      this.rig.render(ctx, {
        entityId: sp.id,
        assetId: bp ? bp.assetId : sp.blueprintId,
        family: bp ? bp.family : 'ORIGAMI',
        accentColor: bp ? bp.accentColor : SCARLET,
        x: sx,
        y: sy,
        scale: 0.66,
        facing,
        timeSec,
        animState: 'walk',
      });

      // Crisp floating archival nameplate tab
      this.drawStationSign(ctx, sx, sy - 76, sp.label, isNearby);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private renderToymakerKid(
    ctx: CanvasRenderingContext2D,
    state: OverworldState,
    timeSec: number
  ): void {
    const x = state.playerX * STAGE_W;
    const y = state.playerY * STAGE_H;
    const flipX = this.kidFlip.sampleScaleX('toymaker-kid', state.playerFacing, timeSec);
    const hop = state.playerMoving ? Math.abs(Math.sin(timeSec * 11)) * 7 : Math.sin(timeSec * 2.5) * 1.5;
    const tilt = state.playerMoving ? Math.sin(timeSec * 11) * 0.07 : 0;

    // Two-layer grounded elliptical contact drop shadow
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x + 4, y + 4.5, 26, 8.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(27, 22, 16, 0.16)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, y + 3, 21, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(20, 16, 12, 0.30)';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y - hop);
    ctx.rotate(tilt);
    ctx.scale(flipX, 1);

    // Crisp white cardstock die-cut sticker rim contoured around Toymaker Kid & set-square!
    ctx.save();
    ctx.fillStyle = '#FCF9F1';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-26, -12);
    ctx.lineTo(-26, -64);
    ctx.lineTo(-10, -56);
    ctx.quadraticCurveTo(0, -68, 13, -58);
    ctx.lineTo(20, -49);
    ctx.lineTo(15, -38);
    ctx.lineTo(18, -14);
    ctx.lineTo(14, 3);
    ctx.lineTo(-14, 3);
    ctx.lineTo(-16, -11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Wooden triangular set-square carried on back/side!
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-22, -16);
    ctx.lineTo(-22, -60);
    ctx.lineTo(14, -16);
    ctx.closePath();
    ctx.fillStyle = MUSTARD;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // Inner cutout triangle in set-square
    ctx.beginPath();
    ctx.moveTo(-16, -22);
    ctx.lineTo(-16, -42);
    ctx.lineTo(0, -22);
    ctx.closePath();
    ctx.fillStyle = IVORY;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Boots
    ctx.fillStyle = '#5A3C22';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.fillRect(-10, -10, 8, 10);
    ctx.strokeRect(-10, -10, 8, 10);
    ctx.fillRect(3, -10, 8, 10);
    ctx.strokeRect(3, -10, 8, 10);

    // Cobalt drafting overalls / apron
    drawRoundedRect(ctx, -12, -34, 24, 25, 4);
    ctx.fillStyle = COBALT;
    ctx.fill();
    ctx.stroke();

    // Cream shirt collar & pocket
    ctx.fillStyle = '#E3C598';
    ctx.fillRect(-8, -32, 16, 8);
    ctx.fillStyle = ORANGE;
    ctx.fillRect(-5, -21, 10, 7);
    ctx.strokeRect(-5, -21, 10, 7);

    // Head
    ctx.beginPath();
    ctx.arc(0, -44, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#F7D7B5';
    ctx.fill();
    ctx.stroke();

    // Cheerful eyes
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(-3, -44, 1.8, 0, Math.PI * 2);
    ctx.arc(5, -44, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Drafting cap with brim pointing forward (+X)
    ctx.beginPath();
    ctx.arc(0, -48, 12, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#8C5E3C';
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-2, -50, 17, 4.5);
    ctx.strokeRect(-2, -50, 17, 4.5);

    ctx.restore();
  }

  private renderNearbyPrompt(
    ctx: CanvasRenderingContext2D,
    state: OverworldState,
    timeSec: number
  ): void {
    let promptText = '';
    if (state.nearbyWildId) {
      promptText = '[SPACE] BATTLE';
    } else if (state.nearbyStationId) {
      const isBridge =
        state.nearbyStationId === 'bridge_lock_1' || state.nearbyStationId === 'bridge_lock_2';
      const unlocked = state.unlockedBridges.includes(state.nearbyStationId);
      promptText = isBridge && !unlocked ? '[SPACE] UNFOLD BRIDGE' : '[SPACE] INTERACT';
    }

    if (!promptText) {
      return;
    }

    const x = state.playerX * STAGE_W;
    const y = state.playerY * STAGE_H - 86 + Math.sin(timeSec * 5.5) * 3;

    ctx.save();
    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    const w = ctx.measureText(promptText).width + 24;
    const h = 26;

    drawRoundedRect(ctx, x - w * 0.5 + 2, y - h * 0.5 + 2, w, h, 13);
    ctx.fillStyle = 'rgba(27, 27, 27, 0.3)';
    ctx.fill();

    drawRoundedRect(ctx, x - w * 0.5, y - h * 0.5, w, h, 13);
    ctx.fillStyle = ORANGE;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(promptText, x, y + 0.5);
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}
