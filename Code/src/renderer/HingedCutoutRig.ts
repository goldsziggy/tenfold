import type { CutoutPartSpec, FiguraFamily } from '../contracts/tenfold.types.ts';
import { FIGURA_BY_ID } from '../data/zone1.manifest.ts';
import type { CutoutAtlasCache } from './CutoutAtlasCache.ts';

export type RigAnimState = 'idle' | 'walk' | 'attack' | 'recoil' | 'capture' | 'celebrate';

export interface RigRenderParams {
  entityId: string;
  assetId: string;
  family: FiguraFamily;
  accentColor?: string;
  x: number;
  y: number;
  scale: number;
  facing: 1 | -1;
  timeSec: number;
  animState: RigAnimState;
  animProgress?: number; // 0..1 for transient states
  isFoil?: boolean;
}

interface FlipRecord {
  facing: 1 | -1;
  fromFacing: 1 | -1;
  flipStartSec: number;
}

const FLIP_DURATION_SEC = 0.14;
const DEG_TO_RAD = Math.PI / 180;
const INK = '#1B1B1B';
const PAPER_RIM = '#FAF7F0';

const BLOCK_RAMP = [
  '#F3E5AB', // 1
  '#E87D4B', // 2
  '#6CC08A', // 3
  '#4A8FE2', // 4
  '#F2C94C', // 5
  '#2D936C', // 6
  '#3B4CCA', // 7
  '#9B51E0', // 8
  '#D14124', // 9
  '#E5A93C', // 10
];

const NINEBRIDGE_CUBES = [
  [-28, -20],
  [-28, -36],
  [-22, -52],
  [-8, -56],
  [8, -56],
  [22, -52],
  [28, -36],
  [28, -20],
  [36, -60],
] as const;

/**
 * Tracks 140ms Paper Mario cardstock horizontal flips (`1 -> 0.08 -> -1`)
 * without allocating per-frame objects.
 */
export class CardstockFlipTracker {
  private readonly states = new Map<string, FlipRecord>();

  public sampleScaleX(
    entityKey: string,
    targetFacing: 1 | -1,
    timeSec: number,
    onFlipTriggered?: () => void
  ): number {
    let rec = this.states.get(entityKey);
    if (!rec) {
      rec = {
        facing: targetFacing,
        fromFacing: targetFacing,
        flipStartSec: -10,
      };
      this.states.set(entityKey, rec);
      return targetFacing;
    }

    if (rec.facing !== targetFacing) {
      rec.fromFacing = rec.facing;
      rec.facing = targetFacing;
      rec.flipStartSec = timeSec;
      if (onFlipTriggered) {
        onFlipTriggered();
      }
    }

    const elapsed = timeSec - rec.flipStartSec;
    if (elapsed < 0 || elapsed >= FLIP_DURATION_SEC) {
      return rec.facing;
    }

    const t = elapsed / FLIP_DURATION_SEC;
    if (t < 0.5) {
      const k = t * 2; // 0..1
      const mag = 1 - (1 - 0.08) * (k * k);
      return rec.fromFacing * mag;
    }

    const k = (t - 0.5) * 2; // 0..1
    const easeOut = 1 - (1 - k) * (1 - k);
    const mag = 0.08 + (1 - 0.08) * easeOut;
    return rec.facing * mag;
  }

  public clear(): void {
    this.states.clear();
  }
}

/**
 * Renders a crisp, subtle antique-brass Ø 3mm eyelet pivot rivet at local (x, y).
 */
export function drawBrassEyelet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number = 2.7
): void {
  ctx.save();
  // Outer antique-brass flange
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#C9963B';
  ctx.fill();
  ctx.lineWidth = Math.max(0.9, radius * 0.38);
  ctx.strokeStyle = '#2B2117';
  ctx.stroke();

  // Warm upper-left metallic chamfer arc
  ctx.beginPath();
  ctx.arc(x - radius * 0.14, y - radius * 0.14, radius * 0.72, Math.PI * 0.9, Math.PI * 1.85);
  ctx.strokeStyle = '#F3D896';
  ctx.lineWidth = Math.max(0.6, radius * 0.24);
  ctx.stroke();

  // Dark recessed eyelet bore
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = '#2E2216';
  ctx.fill();

  // Tiny crisp specular pinpoint
  ctx.beginPath();
  ctx.arc(x - radius * 0.34, y - radius * 0.34, radius * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = PAPER_RIM;
  ctx.fill();
  ctx.restore();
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
 * Hinged 2D paper-cutout Figura renderer with atlas support + Bauhaus vector fallback.
 * Zero per-frame allocations inside render().
 */
export class HingedCutoutRig {
  private readonly atlasCache: CutoutAtlasCache;
  private readonly flipTracker = new CardstockFlipTracker();
  private readonly sortedPartsScratch: CutoutPartSpec[] = [];

  constructor(atlasCache: CutoutAtlasCache) {
    this.atlasCache = atlasCache;
  }

  public renderFigura(
    ctx: CanvasRenderingContext2D,
    assetId: string,
    x: number,
    y: number,
    scale: number,
    facing: 1 | -1,
    timeSec: number,
    animState: RigAnimState = 'idle',
    entityId: string = assetId,
    animProgress: number = 0,
    isFoil: boolean = false
  ): void {
    const bp = FIGURA_BY_ID[assetId];
    this.render(ctx, {
      entityId,
      assetId,
      family: bp ? bp.family : 'ORIGAMI',
      accentColor: bp ? bp.accentColor : '#D14124',
      x,
      y,
      scale,
      facing,
      timeSec,
      animState,
      animProgress,
      isFoil,
    });
  }

  public render(ctx: CanvasRenderingContext2D, params: RigRenderParams): void {
    const {
      entityId,
      assetId,
      family,
      accentColor,
      x,
      y,
      scale,
      facing,
      timeSec,
      animState,
      animProgress = 0,
      isFoil = false,
    } = params;

    const p = Math.max(0, Math.min(1, animProgress));
    const flipScaleX = this.flipTracker.sampleScaleX(entityId, facing, timeSec);

    // Compute smooth, grounded physical motion offsets without allocating
    let offsetX = 0;
    let offsetY = 0;
    let bodyTiltRad = 0;
    let squashX = 1;
    let squashY = 1;
    let swingAmpBoost = 1;
    let swingFreq = 2.1;

    if (animState === 'idle') {
      const breath = Math.sin(timeSec * 2.2);
      offsetY = breath * 1.4;
      bodyTiltRad = Math.sin(timeSec * 1.5) * 0.017;
      squashX = 1 - breath * 0.01;
      squashY = 1 + breath * 0.014;
    } else if (animState === 'walk') {
      const stride = Math.sin(timeSec * 7.4);
      offsetY = -Math.abs(stride) * 5.2;
      bodyTiltRad = stride * 0.06;
      swingFreq = 5.2;
      swingAmpBoost = 1.35;
    } else if (animState === 'attack') {
      const lunge = Math.sin(p * Math.PI);
      offsetX = facing * lunge * 26;
      offsetY = -lunge * 10;
      bodyTiltRad = facing * lunge * 0.14;
      squashX = 1 + lunge * 0.08;
      squashY = 1 - lunge * 0.05;
      swingFreq = 7.4;
      swingAmpBoost = 1.65;
    } else if (animState === 'recoil') {
      const hit = Math.sin(p * Math.PI);
      const rattle = Math.sin(p * Math.PI * 4.5) * (1 - p);
      offsetX = -facing * hit * 16 + rattle * 5;
      offsetY = -hit * 6;
      bodyTiltRad = -facing * hit * 0.18;
      squashX = 1 - hit * 0.1;
      squashY = 1 + hit * 0.08;
      swingAmpBoost = 1.55;
    } else if (animState === 'capture') {
      // Tactile origami fold-capture squash
      const fold = Math.min(1, p * 1.25);
      offsetY = -Math.sin(fold * Math.PI) * 24;
      squashX = 1 - fold * 0.55;
      squashY = 1 - fold * 0.58;
      bodyTiltRad = fold * Math.PI * 0.25 * facing;
      swingAmpBoost = 0.2;
    } else if (animState === 'celebrate') {
      const hop = Math.abs(Math.sin(timeSec * 5.6));
      offsetY = -hop * 14;
      bodyTiltRad = Math.sin(timeSec * 5.6) * 0.075;
      squashX = 1 - hop * 0.045;
      squashY = 1 + hop * 0.06;
      swingFreq = 4.6;
      swingAmpBoost = 1.3;
    }

    // 1. Two-layer grounded contact drop-shadow ellipse on the cardboard board
    const shadowLift = Math.max(0.55, 1 + offsetY / 90);
    const shadowRx = 42 * scale * shadowLift * squashX;
    const shadowRy = 11.5 * scale * shadowLift;
    const shCx = x + offsetX * 0.65;
    const shCy = y + 3.5 * scale;
    ctx.save();
    // Soft ambient studio penumbra offset slightly down-right from top-left lamp
    ctx.beginPath();
    ctx.ellipse(
      shCx + 5 * scale,
      shCy + 2.5 * scale,
      Math.max(10, shadowRx * 1.16),
      Math.max(4, shadowRy * 1.18),
      0,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = 'rgba(24, 18, 12, 0.14)';
    ctx.fill();
    // Crisp dark contact core directly beneath feet
    ctx.beginPath();
    ctx.ellipse(shCx, shCy, Math.max(8, shadowRx * 0.88), Math.max(3, shadowRy * 0.78), 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(20, 15, 10, 0.30)';
    ctx.fill();
    ctx.restore();

    // 2. Transform into rig local coordinate space (origin at ground contact point)
    ctx.save();
    ctx.translate(x + offsetX, y + offsetY);
    ctx.rotate(bodyTiltRad);
    ctx.scale(flipScaleX * scale * squashX, scale * squashY);

    const entry = this.atlasCache.get(assetId);
    if (entry && entry.loaded && entry.image && entry.manifest.parts.length > 0) {
      this.drawAtlasRig(
        ctx,
        entry.image,
        entry.manifest.parts,
        entry.manifest.logicalWidth,
        entry.manifest.logicalHeight,
        entry.manifest.groundY,
        timeSec,
        swingFreq,
        swingAmpBoost
      );
    } else {
      this.drawProceduralRig(ctx, assetId, family, accentColor || '#D14124', timeSec, swingFreq, swingAmpBoost);
    }

    // 3. Optional Foil cardstock shimmer streak
    if (isFoil) {
      const shimmerPhase = ((timeSec * 0.7) % 1.6) - 0.3;
      if (shimmerPhase >= 0 && shimmerPhase <= 1) {
        const sx = -46 + shimmerPhase * 92;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.moveTo(sx - 10, -108);
        ctx.lineTo(sx + 6, -108);
        ctx.lineTo(sx - 12, -8);
        ctx.lineTo(sx - 28, -8);
        ctx.closePath();
        ctx.fillStyle = '#FFE48F';
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Origami fold-capture crisp crease & gold stamp overlay
    if (animState === 'capture' && p > 0.2) {
      const a = Math.min(1, (p - 0.2) / 0.5);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = '#E5A93C';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(-42, -96, 84, 88);
      ctx.beginPath();
      ctx.moveTo(-42, -96);
      ctx.lineTo(42, -8);
      ctx.moveTo(42, -96);
      ctx.lineTo(-42, -8);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawAtlasRig(
    ctx: CanvasRenderingContext2D,
    image: HTMLImageElement,
    parts: CutoutPartSpec[],
    logicalWidth: number,
    logicalHeight: number,
    groundY: number,
    timeSec: number,
    swingFreq: number,
    swingAmpBoost: number
  ): void {
    const scratch = this.sortedPartsScratch;
    scratch.length = 0;
    for (let i = 0; i < parts.length; i += 1) {
      scratch.push(parts[i]);
    }
    scratch.sort((a, b) => a.zIndex - b.zIndex);

    // Normalize high-res atlas manifests (e.g., 280px logical height) to crisp tabletop scale
    const atlasScale = logicalHeight > 190 ? 186 / logicalHeight : 1;
    const originX = logicalWidth * 0.5;

    ctx.save();
    ctx.scale(atlasScale, atlasScale);

    for (let i = 0; i < scratch.length; i += 1) {
      const part = scratch[i];

      // Replace oversized sprite brass_eyelet stamps with a subtle Ø 3mm antique-brass rivet
      if (part.id === 'brass_eyelet') {
        drawBrassEyelet(ctx, part.attachX - originX, part.attachY - groundY, 2.8 / atlasScale);
        continue;
      }

      // Moderate per-part swing so constructs stay tightly assembled and weighty
      const cappedSwing =
        part.id === 'base_torso'
          ? Math.min(part.swingDeg, 2.5) * 0.45
          : Math.min(part.swingDeg, 12) * 0.52;
      const swingRad =
        Math.sin(timeSec * swingFreq + part.phaseOffset) * cappedSwing * swingAmpBoost * DEG_TO_RAD;

      ctx.save();
      ctx.translate(part.attachX - originX, part.attachY - groundY);
      ctx.rotate(swingRad);
      ctx.drawImage(
        image,
        part.sx,
        part.sy,
        part.sw,
        part.sh,
        -part.pivotX,
        -part.pivotY,
        part.sw,
        part.sh
      );

      // Subtle antique-brass pivot rivet at articulated limb joints (omitted on torso & head face)
      if (part.id === 'fore_limb' || part.id === 'wing_flap') {
        drawBrassEyelet(ctx, 0, 0, 2.3 / atlasScale);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  /**
   * High-craft procedural Bauhaus vector-ink hinged cutout fallback.
   * Mirrors the 5 toy families from TENFOLD taxonomy so there is NEVER a blank frame.
   */
  private drawProceduralRig(
    ctx: CanvasRenderingContext2D,
    assetId: string,
    family: FiguraFamily,
    accent: string,
    timeSec: number,
    swingFreq: number,
    swingAmpBoost: number
  ): void {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    switch (family) {
      case 'ORIGAMI':
        this.drawOrigamiRig(ctx, assetId, accent, timeSec, swingFreq, swingAmpBoost);
        break;
      case 'TANGRAM':
        this.drawTangramRig(ctx, assetId, accent, timeSec, swingFreq, swingAmpBoost);
        break;
      case 'DOMINO':
        this.drawDominoRig(ctx, assetId, accent, timeSec, swingFreq, swingAmpBoost);
        break;
      case 'METROLOG':
        this.drawMetrologRig(ctx, assetId, accent, timeSec, swingFreq, swingAmpBoost);
        break;
      case 'TEN-BLOCK':
        this.drawTenBlockRig(ctx, assetId, accent, timeSec, swingFreq, swingAmpBoost);
        break;
    }
  }

  private drawOrigamiRig(
    ctx: CanvasRenderingContext2D,
    assetId: string,
    accent: string,
    timeSec: number,
    freq: number,
    amp: number
  ): void {
    const wingSwing = Math.sin(timeSec * freq) * 14 * amp * DEG_TO_RAD;
    const tailSwing = Math.sin(timeSec * freq + 1.4) * 9 * amp * DEG_TO_RAD;
    const headSwing = Math.sin(timeSec * freq + 0.6) * 7 * amp * DEG_TO_RAD;
    const isBoat = assetId === 'boatlet';
    const isDragon = assetId === 'cranefold';

    if (isBoat) {
      // Newspaper Skiff with twin hinged triangular sails
      ctx.save();
      ctx.translate(-8, -32);
      ctx.rotate(wingSwing * 0.7);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-14, -46);
      ctx.lineTo(18, -10);
      ctx.closePath();
      ctx.fillStyle = PAPER_RIM;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      drawBrassEyelet(ctx, 0, -4, 3);
      ctx.restore();

      ctx.save();
      ctx.translate(10, -34);
      ctx.rotate(-wingSwing * 0.8);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(6, -54);
      ctx.lineTo(28, -4);
      ctx.closePath();
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      drawBrassEyelet(ctx, 2, -5, 3);
      ctx.restore();

      // Folded hull base
      ctx.beginPath();
      ctx.moveTo(-46, -24);
      ctx.lineTo(46, -24);
      ctx.lineTo(30, -4);
      ctx.lineTo(-30, -4);
      ctx.closePath();
      ctx.fillStyle = PAPER_RIM;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Hull fold crease
      ctx.beginPath();
      ctx.moveTo(-30, -4);
      ctx.lineTo(0, -24);
      ctx.lineTo(30, -4);
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      return;
    }

    // Back wing / ear flap
    ctx.save();
    ctx.translate(-8, -56);
    ctx.rotate(wingSwing);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-36, -42);
    ctx.lineTo(6, -34);
    ctx.closePath();
    ctx.fillStyle = '#B8341B';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();

    // Hinged origami tail
    ctx.save();
    ctx.translate(-22, -26);
    ctx.rotate(tailSwing);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-30, -20);
    ctx.lineTo(-18, 4);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    drawBrassEyelet(ctx, -2, -2, 3);
    ctx.restore();

    // Base folded cardstock torso + legs
    ctx.beginPath();
    ctx.moveTo(-26, -14);
    ctx.lineTo(-22, -56);
    ctx.lineTo(18, -52);
    ctx.lineTo(26, -14);
    ctx.lineTo(14, -4);
    ctx.lineTo(6, -20);
    ctx.lineTo(-6, -20);
    ctx.lineTo(-14, -4);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Reverse cream cardstock inner fold triangle
    ctx.beginPath();
    ctx.moveTo(-14, -48);
    ctx.lineTo(16, -46);
    ctx.lineTo(4, -22);
    ctx.closePath();
    ctx.fillStyle = PAPER_RIM;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Foreground hinged wing (Cranefold shows 1/2 & 1/4 fraction folds!)
    ctx.save();
    ctx.translate(-4, -50);
    ctx.rotate(-wingSwing * 1.1);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-30, -48);
    ctx.lineTo(18, -28);
    ctx.lineTo(10, 4);
    ctx.closePath();
    ctx.fillStyle = isDragon ? PAPER_RIM : accent;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    if (isDragon) {
      ctx.beginPath();
      ctx.moveTo(-30, -48);
      ctx.lineTo(4, -14);
      ctx.moveTo(-12, -32);
      ctx.lineTo(18, -28);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = 'bold 9px monospace';
      ctx.fillText('1/2', -10, -29);
      ctx.fillText('1/4', -12, -13);
    }
    drawBrassEyelet(ctx, 0, 0, 3.2);
    ctx.restore();

    // Hinged Origami Head
    ctx.save();
    ctx.translate(16, -56);
    ctx.rotate(headSwing);
    ctx.beginPath();
    ctx.moveTo(-12, 4);
    ctx.lineTo(-4, -24);
    ctx.lineTo(8, -14);
    ctx.lineTo(24, -18);
    ctx.lineTo(30, -4);
    ctx.lineTo(14, 6);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Eye dot
    ctx.beginPath();
    ctx.arc(12, -7, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    drawBrassEyelet(ctx, 0, 0, 3.2);
    ctx.restore();
  }

  private drawTangramRig(
    ctx: CanvasRenderingContext2D,
    assetId: string,
    accent: string,
    timeSec: number,
    freq: number,
    amp: number
  ): void {
    const neckSwing = Math.sin(timeSec * freq) * 8 * amp * DEG_TO_RAD;
    const legSwing = Math.sin(timeSec * freq + 1.5) * 11 * amp * DEG_TO_RAD;
    const isStag = assetId === 'trigonix' || assetId === 'decastag';
    const isBoss = assetId === 'decastag';

    // Back hinged leg triangle
    ctx.save();
    ctx.translate(-16, -28);
    ctx.rotate(-legSwing);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-10, 24);
    ctx.lineTo(8, 22);
    ctx.closePath();
    ctx.fillStyle = '#2563EB';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    drawBrassEyelet(ctx, 0, 0, 3);
    ctx.restore();

    // Front hinged leg triangle
    ctx.save();
    ctx.translate(14, -28);
    ctx.rotate(legSwing);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(12, 24);
    ctx.lineTo(-6, 24);
    ctx.closePath();
    ctx.fillStyle = '#FF5A1F';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    drawBrassEyelet(ctx, 0, 0, 3);
    ctx.restore();

    // 7-piece stained-wood Tangram torso mosaic
    // Piece 1: Large Cobalt Triangle
    ctx.beginPath();
    ctx.moveTo(-26, -26);
    ctx.lineTo(16, -54);
    ctx.lineTo(16, -26);
    ctx.closePath();
    ctx.fillStyle = '#2563EB';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Piece 2: Beechwood Triangle
    ctx.beginPath();
    ctx.moveTo(-26, -26);
    ctx.lineTo(-26, -54);
    ctx.lineTo(16, -54);
    ctx.closePath();
    ctx.fillStyle = '#E3C598';
    ctx.fill();
    ctx.stroke();

    // Piece 3: Signal Orange Parallelogram flank
    ctx.beginPath();
    ctx.moveTo(-36, -34);
    ctx.lineTo(-26, -54);
    ctx.lineTo(-10, -54);
    ctx.lineTo(-20, -34);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.stroke();

    // Hinged Tangram Head & Antlers
    ctx.save();
    ctx.translate(14, -52);
    ctx.rotate(neckSwing);

    // Neck diamond
    ctx.beginPath();
    ctx.moveTo(-6, 4);
    ctx.lineTo(4, -24);
    ctx.lineTo(18, -16);
    ctx.lineTo(8, 8);
    ctx.closePath();
    ctx.fillStyle = '#E5A93C';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Snout triangle
    ctx.beginPath();
    ctx.moveTo(4, -24);
    ctx.lineTo(28, -18);
    ctx.lineTo(16, -8);
    ctx.closePath();
    ctx.fillStyle = '#D14124';
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.beginPath();
    ctx.arc(14, -18, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = PAPER_RIM;
    ctx.fill();

    // Stag / Boss antlers (Decastag wears golden Ten-Frame crown!)
    if (isStag) {
      ctx.beginPath();
      ctx.moveTo(6, -24);
      ctx.lineTo(-4, -46);
      ctx.moveTo(2, -34);
      ctx.lineTo(-14, -40);
      ctx.moveTo(10, -24);
      ctx.lineTo(18, -48);
      ctx.moveTo(14, -36);
      ctx.lineTo(26, -42);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = isBoss ? '#E5A93C' : '#6E4C2B';
      ctx.stroke();

      if (isBoss) {
        // Golden Ten-Frame Crown
        ctx.fillStyle = '#E5A93C';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.fillRect(-10, -56, 32, 12);
        ctx.strokeRect(-10, -56, 32, 12);
        for (let c = 1; c < 5; c += 1) {
          ctx.beginPath();
          ctx.moveTo(-10 + c * 6.4, -56);
          ctx.lineTo(-10 + c * 6.4, -44);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(-10, -50);
        ctx.lineTo(22, -50);
        ctx.stroke();
      }
    }

    drawBrassEyelet(ctx, 0, 0, 3.2);
    ctx.restore();
  }

  private drawDominoRig(
    ctx: CanvasRenderingContext2D,
    assetId: string,
    _accent: string,
    timeSec: number,
    freq: number,
    amp: number
  ): void {
    const armSwing = Math.sin(timeSec * freq) * 14 * amp * DEG_TO_RAD;
    const headSwing = Math.sin(timeSec * freq + 0.8) * 6 * amp * DEG_TO_RAD;
    const isPup = assetId === 'pipcub';
    const isViper = assetId === 'snakeeyes';

    if (isViper) {
      // Twin-pip domino serpent
      const sway = Math.sin(timeSec * freq) * 10 * amp * DEG_TO_RAD;
      for (let seg = 0; seg < 3; seg += 1) {
        ctx.save();
        ctx.translate(-22 + seg * 20, -18 - seg * 16);
        ctx.rotate(sway * (seg + 1) * 0.4);
        drawRoundedRect(ctx, -12, -16, 24, 32, 4);
        ctx.fillStyle = PAPER_RIM;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-10, 0);
        ctx.lineTo(10, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -8, 2.5, 0, Math.PI * 2);
        ctx.arc(0, 8, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
        drawBrassEyelet(ctx, -8, 0, 2.8);
        ctx.restore();
      }
      return;
    }

    if (isPup) {
      // [2|3] Tumbling Domino Pup
      ctx.save();
      ctx.translate(-16, -24);
      ctx.rotate(-armSwing * 0.7);
      drawRoundedRect(ctx, -6, 0, 12, 22, 3);
      ctx.fillStyle = '#E8DFCF';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      drawBrassEyelet(ctx, 0, 2, 2.8);
      ctx.restore();

      ctx.save();
      ctx.translate(16, -24);
      ctx.rotate(armSwing * 0.7);
      drawRoundedRect(ctx, -6, 0, 12, 22, 3);
      ctx.fillStyle = '#E8DFCF';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      drawBrassEyelet(ctx, 0, 2, 2.8);
      ctx.restore();

      // Main [2|3] bakelite domino body
      drawRoundedRect(ctx, -30, -54, 60, 34, 5);
      ctx.fillStyle = PAPER_RIM;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -52);
      ctx.lineTo(0, -22);
      ctx.stroke();
      // Left 2 pips
      this.drawPip(ctx, -20, -45);
      this.drawPip(ctx, -10, -30);
      // Right 3 pips
      this.drawPip(ctx, 8, -45);
      this.drawPip(ctx, 15, -37);
      this.drawPip(ctx, 22, -29);

      // Hinged puppy head
      ctx.save();
      ctx.translate(22, -52);
      ctx.rotate(headSwing);
      drawRoundedRect(ctx, -12, -22, 26, 22, 5);
      ctx.fillStyle = PAPER_RIM;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      this.drawPip(ctx, 2, -13);
      this.drawPip(ctx, 9, -13);
      drawBrassEyelet(ctx, -4, -2, 3);
      ctx.restore();
      return;
    }

    // Clackstack — Articulated Bakelite Domino Golem (matches taxonomy reference!)
    // Legs
    ctx.save();
    ctx.translate(-14, -34);
    ctx.rotate(-armSwing * 0.4);
    drawRoundedRect(ctx, -10, 0, 20, 32, 4);
    ctx.fillStyle = '#EFE9DC';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    this.drawPip(ctx, -4, 10);
    this.drawPip(ctx, 4, 22);
    drawBrassEyelet(ctx, 0, 4, 3);
    ctx.restore();

    ctx.save();
    ctx.translate(14, -34);
    ctx.rotate(armSwing * 0.4);
    drawRoundedRect(ctx, -10, 0, 20, 32, 4);
    ctx.fillStyle = '#EFE9DC';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    this.drawPip(ctx, 0, 16);
    drawBrassEyelet(ctx, 0, 4, 3);
    ctx.restore();

    // Left heavy hinged arm
    ctx.save();
    ctx.translate(-26, -68);
    ctx.rotate(-armSwing);
    drawRoundedRect(ctx, -14, -4, 18, 42, 4);
    ctx.fillStyle = PAPER_RIM;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-12, 16);
    ctx.lineTo(2, 16);
    ctx.stroke();
    this.drawPip(ctx, -5, 7);
    this.drawPip(ctx, -5, 27);
    drawBrassEyelet(ctx, -2, 2, 3.2);
    ctx.restore();

    // Torso stacked bakelite dominoes
    drawRoundedRect(ctx, -24, -76, 48, 44, 5);
    ctx.fillStyle = PAPER_RIM;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-22, -54);
    ctx.lineTo(22, -54);
    ctx.moveTo(0, -74);
    ctx.lineTo(0, -34);
    ctx.stroke();
    this.drawPip(ctx, -14, -67);
    this.drawPip(ctx, -8, -61);
    this.drawPip(ctx, 8, -67);
    this.drawPip(ctx, 14, -61);
    this.drawPip(ctx, -12, -44);
    this.drawPip(ctx, 12, -44);

    // Right heavy hinged arm
    ctx.save();
    ctx.translate(26, -68);
    ctx.rotate(armSwing);
    drawRoundedRect(ctx, -4, -4, 18, 42, 4);
    ctx.fillStyle = PAPER_RIM;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2, 16);
    ctx.lineTo(12, 16);
    ctx.stroke();
    this.drawPip(ctx, 5, 7);
    this.drawPip(ctx, 5, 27);
    drawBrassEyelet(ctx, 2, 2, 3.2);
    ctx.restore();

    // Hinged cube head
    ctx.save();
    ctx.translate(0, -78);
    ctx.rotate(headSwing);
    drawRoundedRect(ctx, -15, -24, 30, 24, 5);
    ctx.fillStyle = PAPER_RIM;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    this.drawPip(ctx, -6, -14);
    this.drawPip(ctx, 6, -14);
    ctx.beginPath();
    ctx.moveTo(-6, -6);
    ctx.lineTo(6, -6);
    ctx.lineWidth = 1.8;
    ctx.stroke();
    drawBrassEyelet(ctx, 0, -2, 3);
    ctx.restore();
  }

  private drawMetrologRig(
    ctx: CanvasRenderingContext2D,
    assetId: string,
    _accent: string,
    timeSec: number,
    freq: number,
    amp: number
  ): void {
    const isOwl = assetId === 'metrowl';

    if (isOwl) {
      // Protractor & Pendulum Owl
      const wingSwing = Math.sin(timeSec * freq) * 14 * amp * DEG_TO_RAD;
      const pendulumSwing = Math.sin(timeSec * freq * 1.1) * 18 * amp * DEG_TO_RAD;

      // Left protractor wing
      ctx.save();
      ctx.translate(-20, -48);
      ctx.rotate(wingSwing);
      ctx.beginPath();
      ctx.arc(0, 0, 28, Math.PI * 0.55, Math.PI * 1.45);
      ctx.closePath();
      ctx.fillStyle = '#E3C598';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      drawBrassEyelet(ctx, 0, 0, 3.2);
      ctx.restore();

      // Right protractor wing
      ctx.save();
      ctx.translate(20, -48);
      ctx.rotate(-wingSwing);
      ctx.beginPath();
      ctx.arc(0, 0, 28, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.closePath();
      ctx.fillStyle = '#E3C598';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      drawBrassEyelet(ctx, 0, 0, 3.2);
      ctx.restore();

      // Wooden owl body
      drawRoundedRect(ctx, -22, -74, 44, 62, 16);
      ctx.fillStyle = '#C89F72';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Swinging brass pendulum core
      ctx.save();
      ctx.translate(0, -48);
      ctx.rotate(pendulumSwing);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 22);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#E5A93C';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 24, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#E5A93C';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = INK;
      ctx.stroke();
      drawBrassEyelet(ctx, 0, 0, 3);
      ctx.restore();

      // Protractor owl brow & eyes
      ctx.beginPath();
      ctx.arc(-9, -62, 8, 0, Math.PI * 2);
      ctx.arc(9, -62, 8, 0, Math.PI * 2);
      ctx.fillStyle = PAPER_RIM;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = INK;
      ctx.stroke();
      this.drawPip(ctx, -9, -62);
      this.drawPip(ctx, 9, -62);
      return;
    }

    // Tapelash — Yellow Carpenter Tape-Measure Chameleon!
    const headSwing = Math.sin(timeSec * freq) * 7 * amp * DEG_TO_RAD;
    const tongueExtend = 18 + (Math.sin(timeSec * freq * 0.9) * 0.5 + 0.5) * 16;

    // Coiled steel tape tail
    ctx.save();
    ctx.translate(-26, -26);
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 1.85);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#E5A93C';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    drawBrassEyelet(ctx, 0, 0, 3);
    ctx.restore();

    // Tape-measure casing torso
    ctx.beginPath();
    ctx.arc(-2, -32, 26, Math.PI, Math.PI * 2);
    ctx.lineTo(24, -12);
    ctx.lineTo(-28, -12);
    ctx.closePath();
    ctx.fillStyle = '#F2C94C';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Ruler tick marks on shell
    ctx.fillStyle = INK;
    ctx.font = 'bold 9px monospace';
    ctx.fillText('1  2  3', -18, -22);
    drawBrassEyelet(ctx, -4, -36, 4.5);

    // Legs
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.moveTo(-14, -12);
    ctx.lineTo(-18, -2);
    ctx.moveTo(12, -12);
    ctx.lineTo(16, -2);
    ctx.stroke();

    // Hinged chameleon head + uncoiling measuring-tape tongue
    ctx.save();
    ctx.translate(20, -34);
    ctx.rotate(headSwing);
    // Uncoiling yellow measuring tape tongue
    ctx.fillStyle = '#F2C94C';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.fillRect(10, 4, tongueExtend, 8);
    ctx.strokeRect(10, 4, tongueExtend, 8);
    // Metal end-hook on tape
    ctx.fillStyle = '#9CA3AF';
    ctx.fillRect(10 + tongueExtend - 3, 2, 4, 12);
    ctx.strokeRect(10 + tongueExtend - 3, 2, 4, 12);

    // Head dome
    ctx.beginPath();
    ctx.moveTo(-6, 12);
    ctx.lineTo(-4, -14);
    ctx.lineTo(18, -8);
    ctx.lineTo(20, 10);
    ctx.closePath();
    ctx.fillStyle = '#E5A93C';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Big chameleon eye dial
    ctx.beginPath();
    ctx.arc(8, -2, 6, 0, Math.PI * 2);
    ctx.fillStyle = PAPER_RIM;
    ctx.fill();
    ctx.stroke();
    this.drawPip(ctx, 9, -2);
    drawBrassEyelet(ctx, 0, 6, 3);
    ctx.restore();
  }

  private drawTenBlockRig(
    ctx: CanvasRenderingContext2D,
    assetId: string,
    accent: string,
    timeSec: number,
    freq: number,
    amp: number
  ): void {
    const sway = Math.sin(timeSec * freq) * 6 * amp * DEG_TO_RAD;

    if (assetId === 'rodtower10') {
      // 10-Unit Modular Rainbow Tower!
      ctx.save();
      ctx.rotate(sway * 0.5);
      const segH = 10.5;
      for (let i = 0; i < 10; i += 1) {
        const segY = -6 - (i + 1) * segH;
        ctx.fillStyle = BLOCK_RAMP[i];
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.fillRect(-15, segY, 30, segH);
        ctx.strokeRect(-15, segY, 30, segH);
        ctx.fillStyle = i >= 5 && i !== 9 ? PAPER_RIM : INK;
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(10 - i), 0, segY + 8.5);
      }
      ctx.textAlign = 'left';
      drawBrassEyelet(ctx, 0, -56, 3.2);
      ctx.restore();
      return;
    }

    if (assetId === 'fivebar') {
      // 5-Unit Mint Rod Caterpillar
      for (let i = 0; i < 5; i += 1) {
        const bx = -38 + i * 16;
        const bob = Math.sin(timeSec * freq + i * 0.7) * 3.5;
        drawRoundedRect(ctx, bx, -28 + bob, 16, 20, 3);
        ctx.fillStyle = i === 4 ? '#E5A93C' : '#2D936C';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        if (i > 0) {
          drawBrassEyelet(ctx, bx, -18 + bob, 2.6);
        }
      }
      // Face on segment 5
      this.drawPip(ctx, 32, -20);
      this.drawPip(ctx, 37, -20);
      return;
    }

    if (assetId === 'ninebridge') {
      // 9-Unit Arch Hound (missing the 10th cube!)
      ctx.save();
      ctx.rotate(sway * 0.45);
      for (let i = 0; i < NINEBRIDGE_CUBES.length; i += 1) {
        const cx = NINEBRIDGE_CUBES[i][0];
        const cy = NINEBRIDGE_CUBES[i][1];
        drawRoundedRect(ctx, cx - 8, cy - 8, 16, 16, 2.5);
        ctx.fillStyle = i === 8 ? '#E5A93C' : accent;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
      drawBrassEyelet(ctx, -22, -52, 2.8);
      drawBrassEyelet(ctx, 22, -52, 2.8);
      this.drawPip(ctx, 39, -62);
      ctx.restore();
      return;
    }

    // Unit-Mite — Cheerful Single [1] Beechwood Cube!
    const hop = Math.abs(Math.sin(timeSec * freq * 1.2)) * 5;
    ctx.save();
    ctx.translate(0, -hop);
    ctx.rotate(sway);

    // Tiny hinged feet
    drawRoundedRect(ctx, -14, -10, 10, 8, 2);
    ctx.fillStyle = '#C89F72';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();
    drawRoundedRect(ctx, 4, -10, 10, 8, 2);
    ctx.fill();
    ctx.stroke();

    // Main [1] Beechwood cube
    drawRoundedRect(ctx, -20, -48, 40, 40, 5);
    ctx.fillStyle = '#F3E5AB';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Laser-etched "1" + cute eyes
    ctx.fillStyle = INK;
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('1', 0, -21);
    ctx.textAlign = 'left';
    this.drawPip(ctx, -8, -36);
    this.drawPip(ctx, 8, -36);
    drawBrassEyelet(ctx, 0, -44, 3);
    ctx.restore();
  }

  private drawPip(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.beginPath();
    ctx.arc(x, y, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
  }
}
