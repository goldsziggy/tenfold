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
const KRAFT_MID = '#C89F72';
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
    // 1. Sunlit Oak Drafting Desk
    const deskGrad = ctx.createLinearGradient(0, 0, STAGE_W, STAGE_H);
    deskGrad.addColorStop(0, '#DFC197');
    deskGrad.addColorStop(0.5, '#C8A170');
    deskGrad.addColorStop(1, '#AE8353');
    ctx.fillStyle = deskGrad;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // Horizontal warm wood grain planks
    ctx.strokeStyle = 'rgba(92, 60, 28, 0.14)';
    ctx.lineWidth = 1.5;
    for (let y = 40; y < STAGE_H; y += 54) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(STAGE_W, y);
      ctx.stroke();
    }

    // Soft warm studio sunlight beams from top-left window
    ctx.save();
    ctx.fillStyle = 'rgba(255, 250, 235, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(440, 0);
    ctx.lineTo(220, 320);
    ctx.lineTo(0, 260);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Desk accessories: Bottom green cutting mat peek, set-square on left, pencil on right
    this.paintDeskProps(ctx);

    // 2. Open Hardcover Storybook Shadow & Blue Cloth Binding
    ctx.save();
    drawRoundedRect(ctx, 74, 134, 1140, 584, 10);
    ctx.fillStyle = 'rgba(32, 22, 12, 0.34)';
    ctx.fill();

    // Hardcover cobalt-slate cloth cover
    drawRoundedRect(ctx, 68, 124, 1144, 584, 8);
    ctx.fillStyle = '#335C7A';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Stacked page thickness edges (bottom left & bottom right)
    ctx.fillStyle = '#DFD5C0';
    ctx.fillRect(84, 672, 548, 22);
    ctx.fillRect(648, 672, 548, 22);
    ctx.strokeStyle = '#8F826C';
    ctx.lineWidth = 1;
    for (let py = 676; py <= 690; py += 4) {
      ctx.beginPath();
      ctx.moveTo(86, py);
      ctx.lineTo(632, py);
      ctx.moveTo(648, py);
      ctx.lineTo(1194, py);
      ctx.stroke();
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(84, 672, 548, 22);
    ctx.strokeRect(648, 672, 548, 22);

    // 3. Left Storybook Page (Unitville Plaza Ivory Courtyard)
    ctx.fillStyle = '#F5EFE2';
    ctx.fillRect(84, 138, 556, 534);

    // Subtle cobblestone / architectural dot-grid courtyard floor
    ctx.fillStyle = 'rgba(138, 118, 92, 0.24)';
    for (let gx = 104; gx < 610; gx += 22) {
      for (let gy = 160; gy < 656; gy += 22) {
        ctx.fillRect(gx, gy, 2.5, 2.5);
      }
    }

    // Warm stone plaza promenade arcs
    ctx.strokeStyle = 'rgba(165, 132, 92, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(340, 480, 175, 110, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(340, 480, 95, 58, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 4. Right Storybook Page Base (Warm Kraft Desert / Wild Diorama)
    ctx.fillStyle = '#EAD8BE';
    ctx.fillRect(640, 138, 556, 534);

    // 5. Three Layered Corrugated-Cardboard Wild Diorama Plateaus on Right Page
    this.paintWildPlateaus(ctx);

    // 6. Center Spine Cut-Paper Stepped River
    this.paintCutPaperRiver(ctx);

    // Book inner border & center spine stitch crease
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.strokeRect(84, 138, 1112, 534);

    // Spine valley shading
    const spineGrad = ctx.createLinearGradient(618, 0, 662, 0);
    spineGrad.addColorStop(0, 'rgba(27, 27, 27, 0)');
    spineGrad.addColorStop(0.5, 'rgba(27, 27, 27, 0.22)');
    spineGrad.addColorStop(1, 'rgba(27, 27, 27, 0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(618, 138, 44, 534);

    // Decorative Plaza Picket Fences & Pop-Up Trees (static perimeter framing)
    this.paintPlazaFencesAndTrees(ctx);

    ctx.restore();
  }

  private paintDeskProps(ctx: CanvasRenderingContext2D): void {
    // Bottom viridian cutting mat peeking out beneath the storybook
    ctx.fillStyle = '#1B4D3E';
    ctx.fillRect(210, 728, 860, 72);
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 230; x < 1060; x += 28) {
      ctx.moveTo(x, 728);
      ctx.lineTo(x, 800);
    }
    for (let y = 746; y < 800; y += 24) {
      ctx.moveTo(210, y);
      ctx.lineTo(1070, y);
    }
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(210, 728, 860, 72);

    // Wooden triangular drafting set-square on left desk edge
    ctx.save();
    ctx.translate(22, 540);
    ctx.rotate(-0.24);
    ctx.beginPath();
    ctx.moveTo(-40, 90);
    ctx.lineTo(52, 90);
    ctx.lineTo(-40, -56);
    ctx.closePath();
    ctx.fillStyle = BEECH;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();

    // Brass drafting pencil on bottom-right desk
    ctx.save();
    ctx.translate(1030, 766);
    ctx.rotate(-0.32);
    ctx.fillStyle = BEECH;
    ctx.fillRect(0, -6, 170, 12);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(0, -6, 170, 12);
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(0, -6);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fillStyle = '#E8D5B5';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private paintCutPaperRiver(ctx: CanvasRenderingContext2D): void {
    const layers = [
      { spread: 64, color: '#BAE6FD' },
      { spread: 48, color: '#38BDF8' },
      { spread: 32, color: '#2563EB' },
      { spread: 16, color: '#1E40AF' },
    ] as const;

    for (let i = 0; i < layers.length; i += 1) {
      const { spread, color } = layers[i];
      ctx.beginPath();
      ctx.moveTo(640 - spread - 10, 140);
      ctx.bezierCurveTo(605 - spread, 270, 675 - spread, 420, 622 - spread, 540);
      ctx.bezierCurveTo(596 - spread, 610, 646 - spread, 650, 640 - spread, 672);
      ctx.lineTo(640 + spread, 672);
      ctx.bezierCurveTo(646 + spread, 650, 596 + spread, 610, 622 + spread, 540);
      ctx.bezierCurveTo(675 + spread, 420, 605 + spread, 270, 640 + spread + 10, 140);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = i === 0 ? INK : 'rgba(250, 247, 240, 0.55)';
      ctx.stroke();
    }
  }

  private paintWildPlateaus(ctx: CanvasRenderingContext2D): void {
    // Sub-Zone 3 (North Alpha Cliffs — high stacked corrugated mesa)
    this.paintPlateauMesa(ctx, 738, 172, 434, 158, '#DFB384', '#B86A42');

    // Sub-Zone 2 (Middle Terrace Plateau)
    this.paintPlateauMesa(ctx, 728, 336, 444, 154, '#D9AF80', '#B37E4D');

    // Sub-Zone 1 (South Entry Plateau)
    this.paintPlateauMesa(ctx, 718, 496, 454, 156, '#E4C295', '#C28A55');

    // Pop-Up Origami Pine Trees & Folded Paper Cacti across plateaus
    this.paintPaperTree(ctx, 766, 232, 0.85);
    this.paintPaperTree(ctx, 1110, 294, 0.92);
    this.paintPaperTree(ctx, 748, 412, 0.72);
    this.paintOrigamiCactus(ctx, 902, 468, 0.85);
    this.paintOrigamiCactus(ctx, 1126, 560, 1.0);
    this.paintOrigamiCactus(ctx, 948, 630, 0.8);
    this.paintOrigamiCactus(ctx, 764, 628, 0.72);
  }

  private paintPlateauMesa(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    topColor: string,
    sideColor: string
  ): void {
    const lipH = 18;
    // Drop shadow
    drawRoundedRect(ctx, x + 5, y + lipH + 4, w, h, 12);
    ctx.fillStyle = 'rgba(42, 28, 14, 0.22)';
    ctx.fill();

    // Corrugated cliff skirt
    drawRoundedRect(ctx, x, y + lipH, w, h, 12);
    ctx.fillStyle = sideColor;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Visible fluting notches along front skirt
    ctx.strokeStyle = 'rgba(27, 27, 27, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let fx = x + 16; fx < x + w - 16; fx += 12) {
      ctx.moveTo(fx, y + h + 4);
      ctx.lineTo(fx, y + h + lipH - 2);
    }
    ctx.stroke();

    // Top walkable cardboard plateau surface
    drawRoundedRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = topColor;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  private paintPlazaFencesAndTrees(ctx: CanvasRenderingContext2D): void {
    // Left perimeter pop-up paper trees
    this.paintPaperTree(ctx, 126, 568, 0.96);
    this.paintPaperTree(ctx, 152, 434, 0.86);
    this.paintPaperTree(ctx, 526, 304, 0.82);

    // Wooden picket fence along front plaza edge
    this.paintPicketFence(ctx, 116, 624, 96);
    this.paintPicketFence(ctx, 368, 634, 150);

    // Park benches
    this.paintCardboardBench(ctx, 148, 608);
    this.paintCardboardBench(ctx, 412, 620);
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

    ctx.fillStyle = '#7A5032';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.fillRect(-6, -24, 12, 24);
    ctx.strokeRect(-6, -24, 12, 24);

    ctx.beginPath();
    ctx.moveTo(0, -76);
    ctx.lineTo(-28, -42);
    ctx.lineTo(-14, -18);
    ctx.lineTo(14, -18);
    ctx.lineTo(28, -42);
    ctx.closePath();
    ctx.fillStyle = '#78A65A';
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -76);
    ctx.lineTo(28, -42);
    ctx.lineTo(14, -18);
    ctx.lineTo(0, -34);
    ctx.closePath();
    ctx.fillStyle = '#4F7A3E';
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
    ctx.fillStyle = '#4D8B55';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;

    // Main column
    drawRoundedRect(ctx, -8, -46, 16, 46, 6);
    ctx.fill();
    ctx.stroke();
    // Left arm
    drawRoundedRect(ctx, -22, -34, 14, 10, 4);
    ctx.fill();
    ctx.stroke();
    drawRoundedRect(ctx, -22, -44, 9, 18, 4);
    ctx.fill();
    ctx.stroke();
    // Right arm
    drawRoundedRect(ctx, 8, -28, 14, 10, 4);
    ctx.fill();
    ctx.stroke();
    drawRoundedRect(ctx, 13, -38, 9, 18, 4);
    ctx.fill();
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
    // 1. TENS ROWHOUSE (10-window stacked balsa rowhouse — architectural math landmark!)
    this.drawTensRowhouse(ctx, 246, 336);

    // 2. HUNDREDS CLOCKHALL (Architect Una Studio at x: 0.31, y: 0.36)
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

    // 5. ONES KIOSK (1-window red/white striped awning booth — foreground left math landmark!)
    this.drawOnesKiosk(ctx, 212, 578);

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

    // Shadow
    ctx.fillStyle = 'rgba(27, 27, 27, 0.18)';
    ctx.fillRect(-44, -6, 94, 14);

    // Tall balsa facade
    ctx.fillStyle = KRAFT_LIGHT;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.fillRect(-42, -130, 84, 130);
    ctx.strokeRect(-42, -130, 84, 130);

    // Pitched roof
    ctx.beginPath();
    ctx.moveTo(-48, -130);
    ctx.lineTo(0, -162);
    ctx.lineTo(48, -130);
    ctx.closePath();
    ctx.fillStyle = KRAFT_DARK;
    ctx.fill();
    ctx.stroke();

    // 10 crisp windows (5 rows x 2 cols = 10!)
    for (let r = 0; r < 5; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        const wx = -28 + c * 34;
        const wy = -120 + r * 20;
        ctx.fillStyle = '#4A3828';
        ctx.fillRect(wx, wy, 20, 13);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(wx, wy, 20, 13);
      }
    }

    // Red striped awning above door
    ctx.fillStyle = SCARLET;
    ctx.fillRect(-24, -22, 48, 10);
    ctx.strokeRect(-24, -22, 48, 10);

    this.drawStationSign(ctx, 0, -172, 'TENS ROWHOUSE', false);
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

    // Shadow
    ctx.fillStyle = 'rgba(27, 27, 27, 0.2)';
    ctx.fillRect(-74, -4, 152, 16);

    // Main grand hall body
    ctx.fillStyle = KRAFT_LIGHT;
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.lineWidth = highlighted ? 3 : 2.2;
    ctx.fillRect(-68, -90, 136, 90);
    ctx.strokeRect(-68, -90, 136, 90);

    // 10x10 tiny laser-etched facade grid panes on wings (models 100!)
    ctx.fillStyle = '#6E4C2B';
    for (let gx = 0; gx < 5; gx += 1) {
      for (let gy = 0; gy < 5; gy += 1) {
        ctx.fillRect(-60 + gx * 7, -76 + gy * 10, 4, 6);
        ctx.fillRect(28 + gx * 7, -76 + gy * 10, 4, 6);
      }
    }

    // Center gable + clock belfry spire
    ctx.beginPath();
    ctx.moveTo(-40, -90);
    ctx.lineTo(0, -124);
    ctx.lineTo(40, -90);
    ctx.closePath();
    ctx.fillStyle = BEECH;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = KRAFT_MID;
    ctx.fillRect(-20, -158, 40, 42);
    ctx.strokeRect(-20, -158, 40, 42);

    ctx.beginPath();
    ctx.moveTo(-24, -158);
    ctx.lineTo(0, -186);
    ctx.lineTo(24, -158);
    ctx.closePath();
    ctx.fillStyle = KRAFT_DARK;
    ctx.fill();
    ctx.stroke();

    // Brass clockface with ticking hands
    ctx.beginPath();
    ctx.arc(0, -76, 20, 0, Math.PI * 2);
    ctx.fillStyle = IVORY;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    const minAng = timeSec * 0.45;
    const hrAng = timeSec * 0.08;
    ctx.beginPath();
    ctx.moveTo(0, -76);
    ctx.lineTo(Math.cos(minAng) * 14, -76 + Math.sin(minAng) * 14);
    ctx.moveTo(0, -76);
    ctx.lineTo(Math.cos(hrAng) * 9, -76 + Math.sin(hrAng) * 9);
    ctx.lineWidth = 2;
    ctx.stroke();

    // Arched entry doors
    ctx.fillStyle = '#5A3C22';
    drawRoundedRect(ctx, -16, -34, 32, 34, 12);
    ctx.fill();
    ctx.stroke();

    this.drawStationSign(
      ctx,
      0,
      -198,
      defeated ? 'CLOCKHALL ✓ CLEARED' : 'HUNDREDS CLOCKHALL',
      highlighted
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

    // Shadow
    ctx.beginPath();
    ctx.ellipse(2, 4, 30, 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(27, 27, 27, 0.22)';
    ctx.fill();

    // Rolled cyan blueprints sticking out the top
    ctx.save();
    ctx.rotate(-0.18);
    ctx.fillStyle = COBALT;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, -14, -68, 16, 40, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#38BDF8';
    drawRoundedRect(ctx, 0, -64, 14, 36, 4);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Cardboard Drafting Cylinder body
    ctx.fillStyle = KRAFT_MID;
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.lineWidth = highlighted ? 3 : 2;
    drawRoundedRect(ctx, -22, -46, 44, 50, 8);
    ctx.fill();
    ctx.stroke();

    // Brass strap band
    ctx.fillStyle = MUSTARD;
    ctx.fillRect(-22, -26, 44, 9);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-22, -26, 44, 9);

    this.drawStationSign(ctx, 0, -78, 'DRAFTING TUBE', highlighted);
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

    // Shadow
    ctx.beginPath();
    ctx.ellipse(2, 5, 36, 12, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(27, 27, 27, 0.22)';
    ctx.fill();

    // Wooden pedestal base
    drawRoundedRect(ctx, -28, -38, 56, 42, 6);
    ctx.fillStyle = MUSTARD;
    ctx.fill();
    ctx.lineWidth = highlighted ? 3 : 2;
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.stroke();

    // Crank dial & chute
    ctx.beginPath();
    ctx.arc(0, -18, 9, 0, Math.PI * 2);
    ctx.fillStyle = IVORY;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();
    const crankAng = Math.sin(timeSec * 1.4) * 0.35;
    ctx.beginPath();
    ctx.moveTo(-6 * Math.cos(crankAng), -18 - 6 * Math.sin(crankAng));
    ctx.lineTo(6 * Math.cos(crankAng), -18 + 6 * Math.sin(crankAng));
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Clear glass capsule globe
    ctx.beginPath();
    ctx.arc(0, -64, 28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(250, 247, 240, 0.78)';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Colorful capsules inside the globe
    for (let i = 0; i < GACHAPON_CAPSULES.length; i += 1) {
      ctx.beginPath();
      ctx.arc(GACHAPON_CAPSULES[i][0], GACHAPON_CAPSULES[i][1], 6.5, 0, Math.PI * 2);
      ctx.fillStyle = GACHAPON_CAPSULES[i][2];
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }

    // Specular highlight arc on glass dome
    ctx.beginPath();
    ctx.arc(-6, -70, 16, Math.PI * 1.1, Math.PI * 1.55);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    this.drawStationSign(ctx, 0, -104, 'GACHAPON SHOP', highlighted);
    ctx.restore();
  }

  private drawOnesKiosk(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);

    // Shadow
    ctx.fillStyle = 'rgba(27, 27, 27, 0.2)';
    ctx.fillRect(-38, -2, 82, 12);

    // Booth base
    ctx.fillStyle = KRAFT_MID;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.fillRect(-36, -62, 72, 62);
    ctx.strokeRect(-36, -62, 72, 62);

    // Single wide window (models "1"!)
    ctx.fillStyle = '#3D2B1F';
    ctx.fillRect(-26, -50, 52, 24);
    ctx.strokeRect(-26, -50, 52, 24);

    // Red & cream striped awning
    for (let s = 0; s < 6; s += 1) {
      ctx.fillStyle = s % 2 === 0 ? SCARLET : IVORY;
      ctx.fillRect(-40 + s * 13.3, -64, 13.5, 14);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-40 + s * 13.3, -64, 13.5, 14);
    }

    // Round wooden "(1)" medallion on roof
    ctx.beginPath();
    ctx.arc(0, -80, 14, 0, Math.PI * 2);
    ctx.fillStyle = BEECH;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1', 0, -79);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    this.drawStationSign(ctx, 0, -102, 'ONES KIOSK', false);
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

    // Warm golden healing glow underneath press
    const pulse = 0.24 + Math.sin(timeSec * 3.0) * 0.08;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.ellipse(0, -8, 48, 22, 0, 0, Math.PI * 2);
    ctx.fillStyle = MUSTARD;
    ctx.fill();
    ctx.restore();

    // Base plinth
    ctx.fillStyle = KRAFT_MID;
    ctx.strokeStyle = highlighted ? ORANGE : INK;
    ctx.lineWidth = highlighted ? 3 : 2;
    ctx.fillRect(-32, -26, 64, 28);
    ctx.strokeRect(-32, -26, 64, 28);

    // Twin upright wooden press columns + top beam
    ctx.fillStyle = BEECH;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.fillRect(-26, -68, 10, 44);
    ctx.strokeRect(-26, -68, 10, 44);
    ctx.fillRect(16, -68, 10, 44);
    ctx.strokeRect(16, -68, 10, 44);
    ctx.fillRect(-30, -74, 60, 11);
    ctx.strokeRect(-30, -74, 60, 11);

    // Animated central wooden screw-press platen
    const pressY = -44 + Math.sin(timeSec * 2.4) * 4;
    ctx.fillStyle = MUSTARD;
    ctx.fillRect(-4, -86, 8, 42);
    ctx.strokeRect(-4, -86, 8, 42);
    // T-handle bar at top
    ctx.fillRect(-20, -88, 40, 7);
    ctx.strokeRect(-20, -88, 40, 7);
    // Platen plate
    ctx.fillStyle = IVORY;
    ctx.fillRect(-16, pressY, 32, 8);
    ctx.strokeRect(-16, pressY, 32, 8);

    this.drawStationSign(ctx, 0, -104, 'ORIGAMI PRESS', highlighted);
    ctx.restore();
  }

  private drawStationSign(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    label: string,
    highlighted: boolean
  ): void {
    ctx.save();
    ctx.font = 'bold 11px "DIN Alternate", "Bahnschrift", sans-serif';
    const w = ctx.measureText(label).width + 18;
    const h = 21;

    drawRoundedRect(ctx, x - w * 0.5 + 2, y - h * 0.5 + 2, w, h, 5);
    ctx.fillStyle = 'rgba(27, 27, 27, 0.24)';
    ctx.fill();

    drawRoundedRect(ctx, x - w * 0.5, y - h * 0.5, w, h, 5);
    ctx.fillStyle = highlighted ? ORANGE : IVORY;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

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
    const bridgeW = 166;
    const bridgeH = 34;

    ctx.save();
    ctx.translate(centerX, centerY);

    if (p < 0.08) {
      // Folded vertically upright on the left riverbank waiting to Make-10!
      const sway = Math.sin(timeSec * 2.5) * 0.03;
      ctx.save();
      ctx.translate(-bridgeW * 0.44, 0);
      ctx.rotate(sway);

      // Upright wooden folded ruler
      ctx.fillStyle = MUSTARD;
      ctx.strokeStyle = highlighted ? ORANGE : INK;
      ctx.lineWidth = highlighted ? 3 : 2.2;
      ctx.fillRect(-14, -84, 28, 86);
      ctx.strokeRect(-14, -84, 28, 86);

      // Vertical ticks 1..5 visible on folded half
      ctx.fillStyle = INK;
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      for (let n = 1; n <= 5; n += 1) {
        const ty = -10 - (n - 1) * 15;
        ctx.fillText(String(n), 0, ty);
      }
      ctx.restore();

      // Prominent "MAKE 10 TO UNFOLD" badge over the river gap
      const badgeW = 148;
      const badgeH = 26;
      drawRoundedRect(ctx, -badgeW * 0.5 + 2, -badgeH * 0.5 + 2, badgeW, badgeH, 6);
      ctx.fillStyle = 'rgba(27, 27, 27, 0.3)';
      ctx.fill();

      drawRoundedRect(ctx, -badgeW * 0.5, -badgeH * 0.5, badgeW, badgeH, 6);
      ctx.fillStyle = highlighted ? ORANGE : IVORY;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      ctx.fillStyle = highlighted ? '#FFFFFF' : SCARLET;
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MAKE 10 TO UNFOLD', 0, 1);
    } else {
      // Smoothly unfolding flat across the river showing crisp 1..10 wooden ruler markings!
      const spanW = bridgeW * (0.28 + 0.72 * p);
      const startX = -bridgeW * 0.5;
      const tilt = (1 - p) * -0.45;

      ctx.save();
      ctx.translate(startX, 0);
      ctx.rotate(tilt);

      // Drop shadow over water
      ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
      ctx.fillRect(0, -bridgeH * 0.5 + 6, spanW, bridgeH);

      // Yellow wooden carpenter-ruler plank
      ctx.fillStyle = '#F2C94C';
      ctx.strokeStyle = highlighted ? ORANGE : INK;
      ctx.lineWidth = highlighted ? 2.8 : 2.2;
      ctx.fillRect(0, -bridgeH * 0.5, spanW, bridgeH);
      ctx.strokeRect(0, -bridgeH * 0.5, spanW, bridgeH);

      // Ruler tick marks and numerals 1..10
      const step = spanW / 10;
      ctx.strokeStyle = INK;
      ctx.fillStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let n = 1; n <= 10; n += 1) {
        const tx = (n - 0.5) * step;
        ctx.beginPath();
        ctx.moveTo(n * step, -bridgeH * 0.5);
        ctx.lineTo(n * step, -bridgeH * 0.5 + 7);
        ctx.stroke();
        if (p > 0.55) {
          ctx.fillText(String(n), tx, 3);
        }
      }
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

    // Grounded soft elliptical drop shadow
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y + 3, 22, 7.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(27, 27, 27, 0.28)';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y - hop);
    ctx.rotate(tilt);
    ctx.scale(flipX, 1);

    // Crisp white cardstock die-cut backing silhouette (Paper Mario sticker rim!)
    ctx.save();
    ctx.fillStyle = IVORY;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    drawRoundedRect(ctx, -20, -64, 42, 66, 14);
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
