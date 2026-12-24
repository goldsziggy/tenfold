import type { BattleCombatant, BattleState } from '../contracts/tenfold.types.ts';
import { CutoutAtlasCache } from '../renderer/CutoutAtlasCache.ts';
import { DioramaBackdrop } from '../renderer/DioramaBackdrop.ts';
import { HingedCutoutRig, type RigAnimState } from '../renderer/HingedCutoutRig.ts';

const STAGE_W = 1280;
const STAGE_H = 800;

// Perspective cardboard pop-up grid geometry (framed cleanly between top HUD & bottom OP-TEN deck)
const BOARD_TOP_Y = 238;
const BOARD_BOT_Y = 580;
const BOARD_LIP_H = 22;
const TOP_LEFT_X = 230;
const TOP_RIGHT_X = 1050;
const BOT_LEFT_X = 130;
const BOT_RIGHT_X = 1150;

const INK = '#1B1B1B';
const KRAFT_LIGHT = '#D4AF83';
const KRAFT_MID = '#C89F72';
const KRAFT_DARK = '#AE8459';
const BEECH = '#E3C598';
const IVORY = '#FAF7F0';
const COBALT = '#2563EB';
const ORANGE = '#FF5A1F';
const MUSTARD = '#E5A93C';
const SCARLET = '#D14124';

const MAX_PARTICLES = 96;
const MAX_CALLOUTS = 16;
const MAX_ENTITY_ANIMS = 12;
const MAX_DRAW_QUEUE = 12;

type ParticleShape = 'rect' | 'tri' | 'dot' | 'ring';

interface FxParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  color: string;
  shape: ParticleShape;
  age: number;
  life: number;
}

interface FxCallout {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  subtext: string;
  bg: string;
  fg: string;
  age: number;
  life: number;
}

interface EntityAnimSlot {
  active: boolean;
  entityId: string;
  state: RigAnimState;
  age: number;
  duration: number;
}

interface ScratchPoint {
  x: number;
  y: number;
  scale: number;
}

interface DrawOrderItem {
  combatant: BattleCombatant;
  isPlayer: boolean;
  isActiveTarget: boolean;
  x: number;
  y: number;
  scale: number;
}

export interface StrikeFxOptions {
  fromCol?: number;
  toCol?: number;
  lane?: number;
  lanes?: number;
  damage?: number;
  isBullseye?: boolean;
  playerId?: string;
  targetId?: string;
}

export interface KnockbackFxOptions {
  fromCol?: number;
  toCol?: number;
  lane?: number;
  lanes?: number;
  targetId?: string;
  bonusCollision?: boolean;
}

export interface CaptureFxOptions {
  col?: number;
  lane?: number;
  lanes?: number;
  targetId?: string;
  isFoil?: boolean;
  label?: string;
}

export interface TenForgeFxOptions {
  col?: number;
  lane?: number;
  lanes?: number;
  bonus?: number;
}

export interface LatchFxOptions {
  success: boolean;
  col?: number;
  lane?: number;
  lanes?: number;
  label?: string;
  playerId?: string;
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

/**
 * Full 1280x800 Pop-Up Cardboard Diorama Battle Scene.
 * Pre-bakes static cardboard board & cutting mat layers; uses fixed-size FX pools
 * for strict zero-allocation 60fps rendering on Intel i915.
 */
export class DioramaBattleScene {
  private readonly backdrop: DioramaBackdrop;
  private readonly rig: HingedCutoutRig;
  private boardCache: HTMLCanvasElement | null = null;
  private boardBaked = false;

  // Pre-allocated pools (zero per-frame allocations)
  private readonly particles: FxParticle[] = [];
  private readonly callouts: FxCallout[] = [];
  private readonly entityAnims: EntityAnimSlot[] = [];
  private readonly drawQueue: DrawOrderItem[] = [];
  private readonly drawPool: DrawOrderItem[] = [];
  private readonly scratchPtA: ScratchPoint = { x: 0, y: 0, scale: 1 };
  private readonly scratchPtB: ScratchPoint = { x: 0, y: 0, scale: 1 };

  private lastTimeSec = -1;
  private shakeMag = 0;
  private shakeTime = 0;
  private tenForgeFlash = 0;
  private lastKnownLanes = 1;

  constructor(atlasCache?: CutoutAtlasCache) {
    const cache = atlasCache ?? new CutoutAtlasCache();
    this.backdrop = new DioramaBackdrop();
    this.rig = new HingedCutoutRig(cache);

    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        rot: 0,
        vrot: 0,
        size: 6,
        color: MUSTARD,
        shape: 'rect',
        age: 0,
        life: 0.5,
      });
    }

    for (let i = 0; i < MAX_CALLOUTS; i += 1) {
      this.callouts.push({
        active: false,
        x: 0,
        y: 0,
        vy: -36,
        text: '',
        subtext: '',
        bg: IVORY,
        fg: INK,
        age: 0,
        life: 1.0,
      });
    }

    for (let i = 0; i < MAX_ENTITY_ANIMS; i += 1) {
      this.entityAnims.push({
        active: false,
        entityId: '',
        state: 'idle',
        age: 0,
        duration: 0.4,
      });
    }

    for (let i = 0; i < MAX_DRAW_QUEUE; i += 1) {
      this.drawPool.push({
        combatant: null as unknown as BattleCombatant,
        isPlayer: false,
        isActiveTarget: false,
        x: 0,
        y: 0,
        scale: 1,
      });
    }
  }

  public update(dtSec: number): void {
    const dt = Math.max(0, Math.min(0.05, dtSec));
    if (dt <= 0) {
      return;
    }

    if (this.shakeMag > 0.05) {
      this.shakeTime += dt * 42;
      this.shakeMag = Math.max(0, this.shakeMag - dt * 26);
    } else {
      this.shakeMag = 0;
    }

    if (this.tenForgeFlash > 0) {
      this.tenForgeFlash = Math.max(0, this.tenForgeFlash - dt * 1.9);
    }

    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      if (p.shape === 'ring') {
        p.size += p.vx * dt;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 380 * dt;
        p.rot += p.vrot * dt;
      }
    }

    for (let i = 0; i < MAX_CALLOUTS; i += 1) {
      const c = this.callouts[i];
      if (!c.active) continue;
      c.age += dt;
      if (c.age >= c.life) {
        c.active = false;
        continue;
      }
      c.y += c.vy * dt;
      c.vy *= 0.94;
    }

    for (let i = 0; i < MAX_ENTITY_ANIMS; i += 1) {
      const slot = this.entityAnims[i];
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.duration) {
        slot.active = false;
      }
    }
  }

  public triggerStrikeFx(opts: StrikeFxOptions = {}): void {
    const lanes = opts.lanes ?? this.lastKnownLanes;
    const lane = opts.lane ?? 0;
    const toCol = opts.toCol ?? 7;
    const isBullseye = Boolean(opts.isBullseye);

    this.getTilePoint(toCol, lane, lanes, this.scratchPtA);
    const tx = this.scratchPtA.x;
    const ty = this.scratchPtA.y - 46;

    if (opts.playerId) {
      this.setEntityAnim(opts.playerId, 'attack', 0.36);
    }
    if (opts.targetId) {
      this.setEntityAnim(opts.targetId, 'recoil', 0.42);
    }

    this.shakeMag = Math.max(this.shakeMag, isBullseye ? 8.5 : 4.5);

    // Expanding blueprint shockwave ring
    this.spawnParticle(tx, ty, 240, 0, 0, 0, 14, isBullseye ? MUSTARD : COBALT, 'ring', 0.38);

    const count = isBullseye ? 20 : 12;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.17;
      const speed = (isBullseye ? 170 : 120) + (i % 5) * 28;
      const color = isBullseye
        ? i % 2 === 0
          ? MUSTARD
          : ORANGE
        : i % 2 === 0
          ? COBALT
          : IVORY;
      this.spawnParticle(
        tx,
        ty,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed - 90,
        angle,
        (i % 2 === 0 ? 1 : -1) * 7,
        isBullseye ? 8 : 6,
        color,
        i % 3 === 0 ? 'tri' : 'rect',
        0.52
      );
    }

    const dmg = opts.damage ?? 0;
    const label = isBullseye ? `BULLSEYE! -${dmg}` : dmg > 0 ? `-${dmg} STABILITY` : 'STRIKE!';
    this.spawnCallout(
      tx,
      ty - 48,
      label,
      isBullseye ? 'EXACT GAP' : '',
      isBullseye ? MUSTARD : IVORY,
      INK,
      1.05
    );
  }

  public triggerKnockbackFx(opts: KnockbackFxOptions = {}): void {
    const lanes = opts.lanes ?? this.lastKnownLanes;
    const lane = opts.lane ?? 0;
    const toCol = opts.toCol ?? 8;

    this.getTilePoint(toCol, lane, lanes, this.scratchPtA);
    const tx = this.scratchPtA.x;
    const ty = this.scratchPtA.y - 22;

    if (opts.targetId) {
      this.setEntityAnim(opts.targetId, 'recoil', 0.45);
    }
    this.shakeMag = Math.max(this.shakeMag, opts.bonusCollision ? 7.5 : 4.0);

    // Cardboard dust puffs & wood chips sliding across tiles
    for (let i = 0; i < 14; i += 1) {
      this.spawnParticle(
        tx - 16 + (i % 5) * 8,
        ty,
        -60 - (i % 4) * 35,
        -70 - (i % 3) * 30,
        i * 0.6,
        6,
        7,
        i % 2 === 0 ? KRAFT_LIGHT : BEECH,
        'rect',
        0.46
      );
    }

    this.spawnCallout(
      tx,
      ty - 64,
      opts.bonusCollision ? 'DOMINO CLACK! +1' : 'KNOCKBACK!',
      '',
      opts.bonusCollision ? ORANGE : BEECH,
      opts.bonusCollision ? IVORY : INK,
      0.95
    );
  }

  public triggerCaptureFx(opts: CaptureFxOptions = {}): void {
    const lanes = opts.lanes ?? this.lastKnownLanes;
    const lane = opts.lane ?? 0;
    const col = opts.col ?? 7;

    this.getTilePoint(col, lane, lanes, this.scratchPtA);
    const tx = this.scratchPtA.x;
    const ty = this.scratchPtA.y - 48;

    if (opts.targetId) {
      this.setEntityAnim(opts.targetId, 'capture', 0.9);
    }
    this.shakeMag = Math.max(this.shakeMag, 6.0);

    this.spawnParticle(tx, ty, 280, 0, 0, 0, 12, MUSTARD, 'ring', 0.55);
    this.spawnParticle(tx, ty, 200, 0, 0, 0, 8, ORANGE, 'ring', 0.48);

    // Origami confetti burst
    const palette = [MUSTARD, ORANGE, COBALT, SCARLET, IVORY];
    for (let i = 0; i < 28; i += 1) {
      const a = (i / 28) * Math.PI * 2;
      const spd = 110 + (i % 6) * 34;
      this.spawnParticle(
        tx,
        ty,
        Math.cos(a) * spd,
        Math.sin(a) * spd - 140,
        a,
        (i % 2 === 0 ? 1 : -1) * 9,
        8.5,
        palette[i % palette.length],
        i % 2 === 0 ? 'tri' : 'rect',
        0.85
      );
    }

    this.spawnCallout(
      tx,
      ty - 62,
      opts.label ?? 'EXACT-ZERO // FOLDED!',
      opts.isFoil ? 'FOIL EDITION STAMP' : 'ADDED TO FOLIO',
      MUSTARD,
      INK,
      1.45
    );
  }

  public triggerTenForgeFx(opts: TenForgeFxOptions = {}): void {
    const lanes = opts.lanes ?? this.lastKnownLanes;
    const lane = opts.lane ?? 0;
    const col = opts.col ?? 5;

    this.getTilePoint(col, lane, lanes, this.scratchPtA);
    const tx = this.scratchPtA.x;
    const ty = this.scratchPtA.y - 68;

    this.tenForgeFlash = 1.0;
    this.shakeMag = Math.max(this.shakeMag, 5.5);

    this.spawnParticle(tx, ty, 320, 0, 0, 0, 18, MUSTARD, 'ring', 0.45);
    for (let i = 0; i < 18; i += 1) {
      const a = (i / 18) * Math.PI * 2;
      this.spawnParticle(
        tx,
        ty,
        Math.cos(a) * 185,
        Math.sin(a) * 145 - 80,
        a,
        8,
        7.5,
        i % 2 === 0 ? MUSTARD : IVORY,
        'tri',
        0.55
      );
    }

    const bonusText = opts.bonus ? `+${opts.bonus} FORCE` : 'BASE-10 WELD';
    this.spawnCallout(tx, ty - 34, 'TEN-FORGE [10]!', bonusText, MUSTARD, INK, 1.1);
  }

  public triggerLatchFx(opts: LatchFxOptions): void {
    const lanes = opts.lanes ?? this.lastKnownLanes;
    const lane = opts.lane ?? 0;
    const col = opts.col ?? 2;

    this.getTilePoint(col, lane, lanes, this.scratchPtA);
    const tx = this.scratchPtA.x;
    const ty = this.scratchPtA.y - 54;

    if (opts.playerId) {
      this.setEntityAnim(opts.playerId, opts.success ? 'celebrate' : 'recoil', 0.48);
    }
    this.shakeMag = Math.max(this.shakeMag, opts.success ? 4.0 : 6.5);

    const ringColor = opts.success ? '#2D936C' : SCARLET;
    this.spawnParticle(tx, ty, 220, 0, 0, 0, 14, ringColor, 'ring', 0.4);
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      this.spawnParticle(
        tx,
        ty,
        Math.cos(a) * 130,
        Math.sin(a) * 120 - 80,
        a,
        6,
        6.5,
        opts.success ? (i % 2 === 0 ? '#6CC08A' : MUSTARD) : SCARLET,
        'rect',
        0.48
      );
    }

    this.spawnCallout(
      tx,
      ty - 46,
      opts.label ?? (opts.success ? 'LATCH PARRIED!' : 'GUARD CRACKED!'),
      opts.success ? 'COUNTER-SPRING' : '',
      opts.success ? '#6CC08A' : SCARLET,
      opts.success ? INK : IVORY,
      1.05
    );
  }

  public hitTestEnemy(canvasX: number, canvasY: number, battle: BattleState): number | null {
    const lanes = Math.max(1, battle.lanes);
    for (let i = battle.enemies.length - 1; i >= 0; i -= 1) {
      const enemy = battle.enemies[i];
      if (enemy.stability <= 0) {
        continue;
      }
      this.getTilePoint(enemy.col, enemy.lane, lanes, this.scratchPtA);
      const ex = this.scratchPtA.x;
      const ey = this.scratchPtA.y;
      const sc = this.scratchPtA.scale;
      // Generous bounding box covering both hinged Figura cutout and hanging stability tag
      const halfW = 58 * sc;
      const topY = ey - 188 * sc;
      const botY = ey + 24 * sc;
      if (canvasX >= ex - halfW && canvasX <= ex + halfW && canvasY >= topY && canvasY <= botY) {
        return i;
      }
    }
    return null;
  }

  public render(ctx: CanvasRenderingContext2D, battle: BattleState, timeSec: number): void {
    // Auto-step FX smoothly if caller drives render(ctx, battle, timeSec) directly
    if (this.lastTimeSec >= 0) {
      const dt = timeSec - this.lastTimeSec;
      if (dt > 0 && dt < 0.25) {
        this.update(dt);
      }
    }
    this.lastTimeSec = timeSec;
    this.lastKnownLanes = Math.max(1, battle.lanes);

    ctx.save();

    // Subtle crisp impact shake
    if (this.shakeMag > 0.05) {
      const sx = Math.sin(this.shakeTime) * this.shakeMag;
      const sy = Math.cos(this.shakeTime * 1.3) * this.shakeMag * 0.65;
      ctx.translate(sx, sy);
    }

    // 1. Pre-baked Viridian Cutting Mat Backdrop
    this.backdrop.render(ctx);

    // 2. Pre-baked Unfolded Corrugated-Cardboard Pop-Up Battle Grid + Corner Scenery
    if (!this.boardBaked) {
      this.bakeBoard();
    }
    if (this.boardCache) {
      ctx.drawImage(this.boardCache, 0, 0);
    } else {
      this.paintBoardDirect(ctx);
    }

    // 3. Dynamic Tile Highlights (Player col, Active Enemy col, occupied recessed number stamps)
    this.renderTileHighlights(ctx, battle, timeSec);

    // 4. Depth-Sorted Hinged Cutout Combatants + Hanging Stability Tags
    this.renderCombatants(ctx, battle, timeSec);

    // 5. Glowing Cobalt Blueprint Gap Measurement Arc (Player -> Active Enemy)
    this.renderBlueprintGapArc(ctx, battle, timeSec);

    // 6. Subtle golden Ten-Forge rim pulse
    if (this.tenForgeFlash > 0.01) {
      ctx.save();
      ctx.strokeStyle = MUSTARD;
      ctx.globalAlpha = this.tenForgeFlash * 0.55;
      ctx.lineWidth = 6;
      ctx.strokeRect(18, 18, STAGE_W - 36, STAGE_H - 36);
      ctx.restore();
    }

    // 7. Pre-allocated FX Particles & Floating Archival Callouts
    this.renderParticles(ctx);
    this.renderCallouts(ctx);

    ctx.restore();
  }

  private getLaneV(lane: number, lanes: number): number {
    if (lanes <= 1) {
      return 0.57;
    }
    if (lanes === 2) {
      return lane === 0 ? 0.7 : 0.36;
    }
    const clamped = Math.max(0, Math.min(2, lane));
    return 0.78 - clamped * 0.26;
  }

  private getTilePoint(col: number, lane: number, lanes: number, out: ScratchPoint): void {
    const clampedCol = Math.max(1, Math.min(10, col));
    const u = (clampedCol - 0.5) / 10;
    const v = this.getLaneV(lane, lanes);
    const leftX = TOP_LEFT_X + (BOT_LEFT_X - TOP_LEFT_X) * v;
    const rightX = TOP_RIGHT_X + (BOT_RIGHT_X - TOP_RIGHT_X) * v;
    out.x = leftX + (rightX - leftX) * u;
    out.y = BOARD_TOP_Y + (BOARD_BOT_Y - BOARD_TOP_Y) * v;
    out.scale = 0.88 + 0.2 * v;
  }

  private projectGridCorner(colEdge: number, v: number, out: ScratchPoint): void {
    const u = colEdge / 10;
    const leftX = TOP_LEFT_X + (BOT_LEFT_X - TOP_LEFT_X) * v;
    const rightX = TOP_RIGHT_X + (BOT_RIGHT_X - TOP_RIGHT_X) * v;
    out.x = leftX + (rightX - leftX) * u;
    out.y = BOARD_TOP_Y + (BOARD_BOT_Y - BOARD_TOP_Y) * v;
    out.scale = 1;
  }

  private bakeBoard(): void {
    this.boardBaked = true;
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
    this.paintBoardDirect(octx);
    this.boardCache = offscreen;
  }

  private paintBoardDirect(ctx: CanvasRenderingContext2D): void {
    // 1. Ground shadow underneath unfolded cardboard board
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(TOP_LEFT_X - 10, BOARD_TOP_Y + 12);
    ctx.lineTo(TOP_RIGHT_X + 10, BOARD_TOP_Y + 12);
    ctx.lineTo(BOT_RIGHT_X + 16, BOARD_BOT_Y + BOARD_LIP_H + 14);
    ctx.lineTo(BOT_LEFT_X - 16, BOARD_BOT_Y + BOARD_LIP_H + 14);
    ctx.closePath();
    ctx.fillStyle = 'rgba(10, 28, 22, 0.42)';
    ctx.fill();
    ctx.restore();

    // 2. Main perspective corrugated-cardboard plane
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(TOP_LEFT_X, BOARD_TOP_Y);
    ctx.lineTo(TOP_RIGHT_X, BOARD_TOP_Y);
    ctx.lineTo(BOT_RIGHT_X, BOARD_BOT_Y);
    ctx.lineTo(BOT_LEFT_X, BOARD_BOT_Y);
    ctx.closePath();

    const boardGrad = ctx.createLinearGradient(0, BOARD_TOP_Y, 0, BOARD_BOT_Y);
    boardGrad.addColorStop(0, '#BC9165');
    boardGrad.addColorStop(0.5, KRAFT_MID);
    boardGrad.addColorStop(1, KRAFT_LIGHT);
    ctx.fillStyle = boardGrad;
    ctx.fill();

    // Subtle alternating kraft checkerboard (10 cols x 3 rows)
    const rows = 3;
    for (let r = 0; r < rows; r += 1) {
      const v0 = r / rows;
      const v1 = (r + 1) / rows;
      for (let c = 0; c < 10; c += 1) {
        if ((r + c) % 2 === 0) {
          this.drawBoardQuad(ctx, c, c + 1, v0, v1, 'rgba(250, 247, 240, 0.08)');
        } else {
          this.drawBoardQuad(ctx, c, c + 1, v0, v1, 'rgba(92, 62, 34, 0.08)');
        }
      }
    }

    // Grid etched lines (10 columns x 3 rows)
    ctx.strokeStyle = 'rgba(58, 38, 20, 0.44)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let c = 1; c < 10; c += 1) {
      const u = c / 10;
      const tx = TOP_LEFT_X + (TOP_RIGHT_X - TOP_LEFT_X) * u;
      const bx = BOT_LEFT_X + (BOT_RIGHT_X - BOT_LEFT_X) * u;
      ctx.moveTo(tx, BOARD_TOP_Y);
      ctx.lineTo(bx, BOARD_BOT_Y);
    }
    for (let r = 1; r < rows; r += 1) {
      const v = r / rows;
      const lx = TOP_LEFT_X + (BOT_LEFT_X - TOP_LEFT_X) * v;
      const rx = TOP_RIGHT_X + (BOT_RIGHT_X - TOP_RIGHT_X) * v;
      const y = BOARD_TOP_Y + (BOARD_BOT_Y - BOARD_TOP_Y) * v;
      ctx.moveTo(lx, y);
      ctx.lineTo(rx, y);
    }
    ctx.stroke();

    // Center fold valley crease between column 5 and column 6
    const foldGrad = ctx.createLinearGradient(622, 0, 658, 0);
    foldGrad.addColorStop(0, 'rgba(52, 34, 18, 0)');
    foldGrad.addColorStop(0.47, 'rgba(52, 34, 18, 0.28)');
    foldGrad.addColorStop(0.5, 'rgba(250, 247, 240, 0.34)');
    foldGrad.addColorStop(0.53, 'rgba(52, 34, 18, 0.22)');
    foldGrad.addColorStop(1, 'rgba(52, 34, 18, 0)');
    ctx.fillStyle = foldGrad;
    ctx.fillRect(622, BOARD_TOP_Y, 36, BOARD_BOT_Y - BOARD_TOP_Y);

    ctx.strokeStyle = '#3E2916';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(640, BOARD_TOP_Y);
    ctx.lineTo(640, BOARD_BOT_Y);
    ctx.stroke();

    // Outer technical ink outline of top board plane
    ctx.beginPath();
    ctx.moveTo(TOP_LEFT_X, BOARD_TOP_Y);
    ctx.lineTo(TOP_RIGHT_X, BOARD_TOP_Y);
    ctx.lineTo(BOT_RIGHT_X, BOARD_BOT_Y);
    ctx.lineTo(BOT_LEFT_X, BOARD_BOT_Y);
    ctx.closePath();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // 3. Laser-etched Beechwood Column Numbers 1..10 along front row strip
    for (let col = 1; col <= 10; col += 1) {
      const u = (col - 0.5) / 10;
      const v = 0.91;
      const lx = TOP_LEFT_X + (BOT_LEFT_X - TOP_LEFT_X) * v;
      const rx = TOP_RIGHT_X + (BOT_RIGHT_X - TOP_RIGHT_X) * v;
      const cx = lx + (rx - lx) * u;
      const cy = BOARD_TOP_Y + (BOARD_BOT_Y - BOARD_TOP_Y) * v;

      // Recessed beechwood tile tag
      drawRoundedRect(ctx, cx - 18, cy - 14, 36, 26, 4);
      ctx.fillStyle = BEECH;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#6E4C2B';
      ctx.stroke();

      ctx.fillStyle = '#3D2712';
      ctx.font = 'bold 16px "DIN Alternate", "Bahnschrift", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(col), cx, cy);
    }

    // 4. Corrugated Cardboard Cutaway Front Edge with Visible Sinusoidal Fluting!
    ctx.fillStyle = '#8C6744';
    ctx.fillRect(BOT_LEFT_X, BOARD_BOT_Y, BOT_RIGHT_X - BOT_LEFT_X, BOARD_LIP_H);

    // Top & bottom kraft liner sheets
    ctx.fillStyle = KRAFT_LIGHT;
    ctx.fillRect(BOT_LEFT_X, BOARD_BOT_Y, BOT_RIGHT_X - BOT_LEFT_X, 4);
    ctx.fillRect(BOT_LEFT_X, BOARD_BOT_Y + BOARD_LIP_H - 4, BOT_RIGHT_X - BOT_LEFT_X, 4);

    // Dark recessed fluting cavities (visible corrugated wave!)
    ctx.fillStyle = '#4A3420';
    ctx.strokeStyle = '#C89F72';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    const fluteStart = BOT_LEFT_X + 4;
    const fluteEnd = BOT_RIGHT_X - 4;
    const fluteMidY = BOARD_BOT_Y + BOARD_LIP_H * 0.5;
    for (let x = fluteStart; x <= fluteEnd; x += 14) {
      // Dark arch hole
      ctx.fillRect(x + 2, BOARD_BOT_Y + 5, 6, BOARD_LIP_H - 10);
    }
    ctx.beginPath();
    for (let x = fluteStart; x <= fluteEnd; x += 7) {
      const y = ((x - fluteStart) / 7) % 2 === 0 ? fluteMidY - 6 : fluteMidY + 6;
      if (x === fluteStart) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Notch at the center fold crease on front edge
    ctx.fillStyle = '#2B1D10';
    ctx.beginPath();
    ctx.moveTo(635, BOARD_BOT_Y + BOARD_LIP_H);
    ctx.lineTo(640, BOARD_BOT_Y + 4);
    ctx.lineTo(645, BOARD_BOT_Y + BOARD_LIP_H);
    ctx.closePath();
    ctx.fill();

    // Technical ink outline on corrugated lip
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.strokeRect(BOT_LEFT_X, BOARD_BOT_Y, BOT_RIGHT_X - BOT_LEFT_X, BOARD_LIP_H);

    // 5. Pop-Up Folded Cardboard Corner Scenery (Cliffs, Origami Trees, Grass Tufts)
    this.paintCornerScenery(ctx);

    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private drawBoardQuad(
    ctx: CanvasRenderingContext2D,
    colStart: number,
    colEnd: number,
    v0: number,
    v1: number,
    fillStyle: string
  ): void {
    const lx0 = TOP_LEFT_X + (BOT_LEFT_X - TOP_LEFT_X) * v0;
    const rx0 = TOP_RIGHT_X + (BOT_RIGHT_X - TOP_RIGHT_X) * v0;
    const lx1 = TOP_LEFT_X + (BOT_LEFT_X - TOP_LEFT_X) * v1;
    const rx1 = TOP_RIGHT_X + (BOT_RIGHT_X - TOP_RIGHT_X) * v1;
    const y0 = BOARD_TOP_Y + (BOARD_BOT_Y - BOARD_TOP_Y) * v0;
    const y1 = BOARD_TOP_Y + (BOARD_BOT_Y - BOARD_TOP_Y) * v1;

    ctx.beginPath();
    ctx.moveTo(lx0 + (rx0 - lx0) * (colStart / 10), y0);
    ctx.lineTo(lx0 + (rx0 - lx0) * (colEnd / 10), y0);
    ctx.lineTo(lx1 + (rx1 - lx1) * (colEnd / 10), y1);
    ctx.lineTo(lx1 + (rx1 - lx1) * (colStart / 10), y1);
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }

  private paintCornerScenery(ctx: CanvasRenderingContext2D): void {
    // Top-Left Pop-Up Cardboard Cliff Mesa
    ctx.save();
    ctx.lineJoin = 'round';
    // Top face
    ctx.beginPath();
    ctx.moveTo(214, 214);
    ctx.lineTo(410, 214);
    ctx.lineTo(390, 266);
    ctx.lineTo(192, 266);
    ctx.closePath();
    ctx.fillStyle = '#D9B88C';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Front vertical folded cliff face
    ctx.beginPath();
    ctx.moveTo(192, 266);
    ctx.lineTo(390, 266);
    ctx.lineTo(390, 304);
    ctx.lineTo(192, 304);
    ctx.closePath();
    ctx.fillStyle = KRAFT_DARK;
    ctx.fill();
    ctx.stroke();

    // Right bevel face
    ctx.beginPath();
    ctx.moveTo(410, 214);
    ctx.lineTo(432, 248);
    ctx.lineTo(390, 304);
    ctx.lineTo(390, 266);
    ctx.closePath();
    ctx.fillStyle = '#997149';
    ctx.fill();
    ctx.stroke();

    // Pop-up Origami Pine Trees on Top-Left Cliff
    this.drawOrigamiTree(ctx, 298, 224, 1.05);
    this.drawOrigamiTree(ctx, 248, 232, 0.72);
    this.drawOrigamiTree(ctx, 356, 236, 0.65);

    // Top-Right Pop-Up Cardboard Cliff Mesa
    ctx.beginPath();
    ctx.moveTo(868, 214);
    ctx.lineTo(1062, 214);
    ctx.lineTo(1086, 268);
    ctx.lineTo(892, 268);
    ctx.closePath();
    ctx.fillStyle = '#D9B88C';
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(892, 268);
    ctx.lineTo(1086, 268);
    ctx.lineTo(1086, 306);
    ctx.lineTo(892, 306);
    ctx.closePath();
    ctx.fillStyle = KRAFT_DARK;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(868, 214);
    ctx.lineTo(892, 268);
    ctx.lineTo(892, 306);
    ctx.lineTo(848, 250);
    ctx.closePath();
    ctx.fillStyle = '#997149';
    ctx.fill();
    ctx.stroke();

    // Grass tufts around cliffs & front corners
    this.drawPaperBush(ctx, 434, 246, 0.9);
    this.drawPaperBush(ctx, 972, 226, 0.85);
    this.drawPaperBush(ctx, 180, 536, 1.05);
    this.drawPaperBush(ctx, 1084, 534, 1.0);

    // Bottom-Left folded low cardboard outcrop
    ctx.beginPath();
    ctx.moveTo(132, 526);
    ctx.lineTo(222, 540);
    ctx.lineTo(256, 578);
    ctx.lineTo(130, 578);
    ctx.closePath();
    ctx.fillStyle = KRAFT_DARK;
    ctx.fill();
    ctx.stroke();

    // Bottom-Right folded low cardboard outcrop
    ctx.beginPath();
    ctx.moveTo(1148, 526);
    ctx.lineTo(1056, 540);
    ctx.lineTo(1022, 578);
    ctx.lineTo(1150, 578);
    ctx.closePath();
    ctx.fillStyle = KRAFT_DARK;
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawOrigamiTree(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Trunk
    ctx.fillStyle = '#8C5E3C';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.fillRect(-6, -24, 12, 24);
    ctx.strokeRect(-6, -24, 12, 24);

    // Polyhedral paper crown (light & dark fold facets)
    ctx.beginPath();
    ctx.moveTo(0, -82);
    ctx.lineTo(-32, -46);
    ctx.lineTo(-16, -18);
    ctx.lineTo(18, -18);
    ctx.lineTo(32, -46);
    ctx.closePath();
    ctx.fillStyle = '#7AA866';
    ctx.fill();
    ctx.stroke();

    // Shaded right facet
    ctx.beginPath();
    ctx.moveTo(0, -82);
    ctx.lineTo(32, -46);
    ctx.lineTo(18, -18);
    ctx.lineTo(0, -34);
    ctx.closePath();
    ctx.fillStyle = '#537E44';
    ctx.fill();
    ctx.stroke();

    // Highlight top-left facet
    ctx.beginPath();
    ctx.moveTo(0, -82);
    ctx.lineTo(-32, -46);
    ctx.lineTo(0, -34);
    ctx.closePath();
    ctx.fillStyle = '#9BC27F';
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawPaperBush(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;

    const blades = [
      [-18, -26, -6, 0, '#6B9957'],
      [-6, -34, 4, 0, '#8DB871'],
      [8, -28, 16, 0, '#558045'],
      [20, -22, 10, 0, '#7AA866'],
    ] as const;

    for (let i = 0; i < blades.length; i += 1) {
      const [tipX, tipY, baseX, baseY, color] = blades[i];
      ctx.beginPath();
      ctx.moveTo(baseX - 8, baseY);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(baseX + 8, baseY);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderTileHighlights(
    ctx: CanvasRenderingContext2D,
    battle: BattleState,
    timeSec: number
  ): void {
    const lanes = Math.max(1, battle.lanes);
    const activeEnemy = battle.enemies[battle.activeEnemyIndex] ?? battle.enemies[0];

    // Subtle step path highlight between player.col and activeEnemy.col
    if (activeEnemy && activeEnemy.stability > 0) {
      const minCol = Math.min(battle.player.col, activeEnemy.col);
      const maxCol = Math.max(battle.player.col, activeEnemy.col);
      for (let c = minCol; c <= maxCol; c += 1) {
        const isEnd = c === battle.player.col || c === activeEnemy.col;
        this.drawBoardQuad(
          ctx,
          c - 1,
          c,
          0.0,
          1.0,
          isEnd ? 'rgba(37, 99, 235, 0.14)' : 'rgba(37, 99, 235, 0.06)'
        );
      }
    }

    // Highlight Player's recessed beechwood tile
    this.drawOccupiedTileBadge(ctx, battle.player.col, battle.player.lane, lanes, MUSTARD, false, timeSec);

    // Highlight Enemy tiles (active target pulses with Signal Orange)
    for (let i = 0; i < battle.enemies.length; i += 1) {
      const enemy = battle.enemies[i];
      if (enemy.stability <= 0) continue;
      const isActive = i === battle.activeEnemyIndex;
      this.drawOccupiedTileBadge(
        ctx,
        enemy.col,
        enemy.lane,
        lanes,
        isActive ? ORANGE : '#8C6744',
        isActive,
        timeSec
      );
    }
  }

  private drawOccupiedTileBadge(
    ctx: CanvasRenderingContext2D,
    col: number,
    lane: number,
    lanes: number,
    ringColor: string,
    pulseTarget: boolean,
    timeSec: number
  ): void {
    const vCenter = this.getLaneV(lane, lanes);
    const vHalf = lanes <= 1 ? 0.15 : 0.125;
    const v0 = Math.max(0.02, vCenter - vHalf);
    const v1 = Math.min(0.98, vCenter + vHalf);

    // Light recessed cream paper square under combatant (just like reference!)
    this.drawBoardQuad(ctx, col - 1, col, v0, v1, 'rgba(250, 247, 240, 0.36)');

    this.projectGridCorner(col - 1, v0, this.scratchPtA);
    this.projectGridCorner(col, v0, this.scratchPtB);
    const x0 = this.scratchPtA.x;
    const y0 = this.scratchPtA.y;
    const x1 = this.scratchPtB.x;
    const y1 = this.scratchPtB.y;
    this.projectGridCorner(col, v1, this.scratchPtA);
    const x2 = this.scratchPtA.x;
    const y2 = this.scratchPtA.y;
    this.projectGridCorner(col - 1, v1, this.scratchPtB);
    const x3 = this.scratchPtB.x;
    const y3 = this.scratchPtB.y;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.closePath();
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = pulseTarget ? 3.2 : 2.2;
    if (pulseTarget) {
      ctx.setLineDash([8, 4]);
      ctx.lineDashOffset = -timeSec * 22;
    }
    ctx.stroke();
    ctx.restore();

    // Small crisp column number etched on bottom-right corner of occupied tile
    ctx.save();
    ctx.fillStyle = '#4A3420';
    ctx.font = 'bold 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(String(col), x2 - 7, y2 - 6);
    ctx.restore();

    if (pulseTarget) {
      this.getTilePoint(col, lane, lanes, this.scratchPtA);
      const pulse = 1 + Math.sin(timeSec * 5.2) * 0.06;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(
        this.scratchPtA.x,
        this.scratchPtA.y + 4,
        46 * this.scratchPtA.scale * pulse,
        14 * this.scratchPtA.scale * pulse,
        0,
        0,
        Math.PI * 2
      );
      ctx.strokeStyle = ORANGE;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderCombatants(
    ctx: CanvasRenderingContext2D,
    battle: BattleState,
    timeSec: number
  ): void {
    const lanes = Math.max(1, battle.lanes);
    const queue = this.drawQueue;
    queue.length = 0;
    let poolIdx = 0;

    // Queue Player
    this.getTilePoint(battle.player.col, battle.player.lane, lanes, this.scratchPtA);
    const playerSlot = this.drawPool[poolIdx++];
    playerSlot.combatant = battle.player;
    playerSlot.isPlayer = true;
    playerSlot.isActiveTarget = false;
    playerSlot.x = this.scratchPtA.x;
    playerSlot.y = this.scratchPtA.y;
    playerSlot.scale = this.scratchPtA.scale;
    queue.push(playerSlot);

    // Queue Living Enemies (or currently capture-animating enemy)
    for (let i = 0; i < battle.enemies.length && poolIdx < MAX_DRAW_QUEUE; i += 1) {
      const enemy = battle.enemies[i];
      const slot = this.findEntityAnim(enemy.id);
      const isCapturing = slot !== null && slot.state === 'capture';
      if (enemy.stability <= 0 && !isCapturing) {
        continue;
      }
      this.getTilePoint(enemy.col, enemy.lane, lanes, this.scratchPtA);
      const item = this.drawPool[poolIdx++];
      item.combatant = enemy;
      item.isPlayer = false;
      item.isActiveTarget = i === battle.activeEnemyIndex;
      item.x = this.scratchPtA.x;
      item.y = this.scratchPtA.y;
      item.scale = this.scratchPtA.scale * (enemy.isBoss ? 1.18 : 1.0);
      queue.push(item);
    }

    // Back-to-front depth sort by ground Y
    queue.sort((a, b) => a.y - b.y);

    for (let i = 0; i < queue.length; i += 1) {
      const item = queue[i];
      const c = item.combatant;
      const animSlot = this.findEntityAnim(c.id);
      const animState: RigAnimState = animSlot
        ? animSlot.state
        : battle.phase === 'victory' || battle.phase === 'captured'
          ? item.isPlayer
            ? 'celebrate'
            : 'capture'
          : 'idle';
      const animProgress = animSlot ? Math.min(1, animSlot.age / animSlot.duration) : 0;

      this.rig.render(ctx, {
        entityId: c.id,
        assetId: c.assetId,
        family: c.family,
        x: item.x,
        y: item.y,
        scale: item.scale,
        facing: c.facing,
        timeSec,
        animState,
        animProgress,
      });

      if (!item.isPlayer && c.stability > 0) {
        this.renderEnemyStabilityTag(ctx, c, item.x, item.y, item.scale, item.isActiveTarget, timeSec);
      }
    }
  }

  private renderEnemyStabilityTag(
    ctx: CanvasRenderingContext2D,
    enemy: BattleCombatant,
    x: number,
    y: number,
    scale: number,
    isActive: boolean,
    timeSec: number
  ): void {
    const bob = Math.sin(timeSec * 3.1 + enemy.col) * 2.2;
    const tagW = 86;
    const tagH = 54;
    const tagX = x - tagW * 0.5;
    const tagY = y - 166 * scale + bob;

    ctx.save();

    // Balance-Scale Vector Icon perched above the paper tag (matches 02_opten_battle.jpg!)
    const scX = x;
    const scY = tagY - 22;
    ctx.fillStyle = IVORY;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, scX - 24, scY - 17, 48, 30, 6);
    ctx.fill();
    ctx.stroke();

    // Scale stand & beam
    ctx.beginPath();
    ctx.moveTo(scX, scY - 11);
    ctx.lineTo(scX, scY + 7);
    ctx.moveTo(scX - 9, scY + 7);
    ctx.lineTo(scX + 9, scY + 7);
    ctx.moveTo(scX - 14, scY - 7);
    ctx.lineTo(scX + 14, scY - 7);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Left & right balance pans
    ctx.beginPath();
    ctx.moveTo(scX - 14, scY - 7);
    ctx.lineTo(scX - 18, scY + 1);
    ctx.lineTo(scX - 10, scY + 1);
    ctx.closePath();
    ctx.moveTo(scX + 14, scY - 7);
    ctx.lineTo(scX + 10, scY + 1);
    ctx.lineTo(scX + 18, scY + 1);
    ctx.closePath();
    ctx.fillStyle = enemy.captureMode === 'exact_ten' ? MUSTARD : COBALT;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Archival hanging paper tag shadow
    drawRoundedRect(ctx, tagX + 3, tagY + 3, tagW, tagH, 5);
    ctx.fillStyle = 'rgba(27, 27, 27, 0.24)';
    ctx.fill();

    // Archival paper tag body
    drawRoundedRect(ctx, tagX, tagY, tagW, tagH, 5);
    ctx.fillStyle = IVORY;
    ctx.fill();
    ctx.lineWidth = isActive ? 2.6 : 2;
    ctx.strokeStyle = isActive ? ORANGE : INK;
    ctx.stroke();

    // Top punch hole rivet
    ctx.beginPath();
    ctx.arc(x, tagY + 7, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#3E3021';
    ctx.fill();

    // Big Stability numeral
    ctx.fillStyle = INK;
    ctx.font = 'bold 22px "DIN Alternate", "Bahnschrift", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(enemy.stability), x, tagY + 25);

    // Caption ("STABILITY" or "EXACT 10")
    ctx.fillStyle = enemy.captureMode === 'exact_ten' ? SCARLET : '#4A4A4A';
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.fillText(enemy.captureMode === 'exact_ten' ? 'STABILITY · =10' : 'STABILITY', x, tagY + 43);

    // Armor Shield Badge beside tag if armor > 0
    if (enemy.armor > 0) {
      const shX = tagX + tagW + 16;
      const shY = tagY + 24;
      ctx.beginPath();
      ctx.moveTo(shX, shY - 17);
      ctx.lineTo(shX + 15, shY - 11);
      ctx.lineTo(shX + 13, shY + 6);
      ctx.lineTo(shX, shY + 17);
      ctx.lineTo(shX - 13, shY + 6);
      ctx.lineTo(shX - 15, shY - 11);
      ctx.closePath();
      ctx.fillStyle = '#3B4CCA';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      ctx.fillStyle = IVORY;
      ctx.font = 'bold 13px "JetBrains Mono", monospace';
      ctx.fillText(String(enemy.armor), shX, shY + 1);
    }

    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private renderBlueprintGapArc(
    ctx: CanvasRenderingContext2D,
    battle: BattleState,
    timeSec: number
  ): void {
    const activeEnemy = battle.enemies[battle.activeEnemyIndex] ?? battle.enemies[0];
    if (!activeEnemy || activeEnemy.stability <= 0) {
      return;
    }

    const lanes = Math.max(1, battle.lanes);
    this.getTilePoint(battle.player.col, battle.player.lane, lanes, this.scratchPtA);
    this.getTilePoint(activeEnemy.col, activeEnemy.lane, lanes, this.scratchPtB);

    const startX = this.scratchPtA.x + 18;
    const startY = this.scratchPtA.y - 74 * this.scratchPtA.scale;
    const endX = this.scratchPtB.x - 24;
    const endY = this.scratchPtB.y - 78 * this.scratchPtB.scale;

    const midX = (startX + endX) * 0.5;
    const span = Math.abs(endX - startX);
    const arcLift = Math.max(85, Math.min(165, span * 0.34));
    const ctrlY = Math.min(startY, endY) - arcLift;

    const evalState = battle.lastEvaluation;
    const isGolden = Boolean(evalState && (evalState.isBullseye || evalState.hasTenForge));
    const primaryColor = isGolden ? MUSTARD : COBALT;
    const glowColor = isGolden ? 'rgba(229, 169, 60, 0.45)' : 'rgba(56, 189, 248, 0.42)';

    ctx.save();

    // 1. Soft blueprint outer glow
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(midX, ctrlY, endX, endY);
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 2. Crisp Cobalt (or Golden) vector stroke
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(midX, ctrlY, endX, endY);
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 5;
    ctx.stroke();

    // 3. Luminous white inner drafting dash animated along the arc
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(midX, ctrlY, endX, endY);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -timeSec * 38;
    ctx.stroke();
    ctx.setLineDash([]);

    // 4. Crisp Arrowhead tangent at end point
    const tanX = endX - midX;
    const tanY = endY - ctrlY;
    const angle = Math.atan2(tanY, tanX);
    ctx.save();
    ctx.translate(endX, endY);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-14, -9);
    ctx.lineTo(-10, 0);
    ctx.lineTo(-14, 9);
    ctx.closePath();
    ctx.fillStyle = isGolden ? '#FFE48F' : '#BAE6FD';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = primaryColor;
    ctx.stroke();
    ctx.restore();

    // 5. Bold Archival Pill Label at Apex: e.g. "7 - 2 = GAP 5!"
    const hiCol = Math.max(battle.player.col, activeEnemy.col);
    const loCol = Math.min(battle.player.col, activeEnemy.col);
    const gap = Math.abs(activeEnemy.col - battle.player.col);
    const mainLabel =
      gap > 0 ? `${hiCol} - ${loCol} = GAP ${gap}!` : `COL ${battle.player.col} · GAP 0!`;

    // Quadratic bezier midpoint at t = 0.5
    const apexX = 0.25 * startX + 0.5 * midX + 0.25 * endX;
    const apexY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY - 22;

    ctx.font = 'bold 20px "DIN Alternate", "Bahnschrift", sans-serif';
    const textW = ctx.measureText(mainLabel).width;
    const pillW = Math.max(176, textW + 34);
    const pillH = 36;
    const pillX = apexX - pillW * 0.5;
    const pillY = apexY - pillH * 0.5;

    // Hard graphic drop shadow
    drawRoundedRect(ctx, pillX + 3, pillY + 3, pillW, pillH, 18);
    ctx.fillStyle = 'rgba(27, 27, 27, 0.34)';
    ctx.fill();

    // Pill fill
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 18);
    ctx.fillStyle = isGolden ? MUSTARD : COBALT;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.fillStyle = isGolden ? INK : '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainLabel, apexX, apexY + 1);

    // Golden Sub-Pill Badge when Bullseye or Ten-Forge is primed!
    if (isGolden) {
      const subText =
        evalState.hasTenForge && evalState.isBullseye
          ? 'TEN-FORGE + BULLSEYE!'
          : evalState.hasTenForge
            ? 'TEN-FORGE [10] PRIMED!'
            : 'BULLSEYE LOCKED!';
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      const subW = ctx.measureText(subText).width + 20;
      const subX = apexX - subW * 0.5;
      const subY = pillY - 22;
      drawRoundedRect(ctx, subX, subY, subW, 20, 10);
      ctx.fillStyle = ORANGE;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(subText, apexX, subY + 10.5);
    }

    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private renderParticles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = this.particles[i];
      if (!p.active) continue;
      const t = p.age / p.life;
      const alpha = 1 - t * t;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.shape === 'ring') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, 4.5 * (1 - t));
        ctx.stroke();
      } else if (p.shape === 'tri') {
        const s = p.size;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.9, s * 0.75);
        ctx.lineTo(-s * 0.9, s * 0.75);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = INK;
        ctx.stroke();
      } else if (p.shape === 'dot') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
      } else {
        const s = p.size;
        ctx.fillStyle = p.color;
        ctx.fillRect(-s * 0.5, -s * 0.4, s, s * 0.8);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = INK;
        ctx.strokeRect(-s * 0.5, -s * 0.4, s, s * 0.8);
      }
      ctx.restore();
    }
  }

  private renderCallouts(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < MAX_CALLOUTS; i += 1) {
      const c = this.callouts[i];
      if (!c.active) continue;
      const t = c.age / c.life;
      const alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const popScale = t < 0.14 ? 0.65 + (t / 0.14) * 0.42 : 1.0;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(c.x, c.y);
      ctx.scale(popScale, popScale);

      ctx.font = 'bold 16px "DIN Alternate", "Bahnschrift", sans-serif';
      const w = Math.max(118, ctx.measureText(c.text).width + 26);
      const h = c.subtext ? 40 : 28;
      const rx = -w * 0.5;
      const ry = -h * 0.5;

      drawRoundedRect(ctx, rx + 2, ry + 2, w, h, 6);
      ctx.fillStyle = 'rgba(27, 27, 27, 0.28)';
      ctx.fill();

      drawRoundedRect(ctx, rx, ry, w, h, 6);
      ctx.fillStyle = c.bg;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      ctx.fillStyle = c.fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.text, 0, c.subtext ? -6 : 1);

      if (c.subtext) {
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.fillText(c.subtext, 0, 10);
      }

      ctx.restore();
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    rot: number,
    vrot: number,
    size: number,
    color: string,
    shape: ParticleShape,
    life: number
  ): void {
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = vx;
        p.vy = vy;
        p.rot = rot;
        p.vrot = vrot;
        p.size = size;
        p.color = color;
        p.shape = shape;
        p.age = 0;
        p.life = life;
        return;
      }
    }
  }

  private spawnCallout(
    x: number,
    y: number,
    text: string,
    subtext: string,
    bg: string,
    fg: string,
    life: number
  ): void {
    for (let i = 0; i < MAX_CALLOUTS; i += 1) {
      const c = this.callouts[i];
      if (!c.active) {
        c.active = true;
        c.x = x;
        c.y = y;
        c.vy = -34;
        c.text = text;
        c.subtext = subtext;
        c.bg = bg;
        c.fg = fg;
        c.age = 0;
        c.life = life;
        return;
      }
    }
  }

  private setEntityAnim(entityId: string, state: RigAnimState, duration: number): void {
    let freeSlot: EntityAnimSlot | null = null;
    for (let i = 0; i < MAX_ENTITY_ANIMS; i += 1) {
      const slot = this.entityAnims[i];
      if (slot.active && slot.entityId === entityId) {
        slot.state = state;
        slot.age = 0;
        slot.duration = duration;
        return;
      }
      if (!slot.active && !freeSlot) {
        freeSlot = slot;
      }
    }
    if (freeSlot) {
      freeSlot.active = true;
      freeSlot.entityId = entityId;
      freeSlot.state = state;
      freeSlot.age = 0;
      freeSlot.duration = duration;
    }
  }

  private findEntityAnim(entityId: string): EntityAnimSlot | null {
    for (let i = 0; i < MAX_ENTITY_ANIMS; i += 1) {
      const slot = this.entityAnims[i];
      if (slot.active && slot.entityId === entityId) {
        return slot;
      }
    }
    return null;
  }
}
