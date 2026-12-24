/**
 * Offscreen-cached static viridian cutting mat backdrop (`1280x800`).
 * Pre-bakes grid ticks, 1..12 ruler border, matte grain, brushed-aluminum ruler (top-left),
 * and drafting pencil (top-right) so runtime draw cost is a single drawImage() call.
 */
export class DioramaBackdrop {
  public static readonly WIDTH = 1280;
  public static readonly HEIGHT = 800;

  private cacheCanvas: HTMLCanvasElement | null = null;
  private baked = false;

  public render(ctx: CanvasRenderingContext2D): void {
    if (!this.baked) {
      this.bake();
    }

    if (this.cacheCanvas) {
      ctx.drawImage(this.cacheCanvas, 0, 0);
    } else {
      this.paintDirect(ctx);
    }
  }

  private bake(): void {
    this.baked = true;
    if (typeof document === 'undefined') {
      return;
    }
    const offscreen = document.createElement('canvas');
    offscreen.width = DioramaBackdrop.WIDTH;
    offscreen.height = DioramaBackdrop.HEIGHT;
    const octx = offscreen.getContext('2d');
    if (!octx) {
      return;
    }
    this.paintDirect(octx);
    this.cacheCanvas = offscreen;
  }

  private paintDirect(ctx: CanvasRenderingContext2D): void {
    const W = DioramaBackdrop.WIDTH;
    const H = DioramaBackdrop.HEIGHT;

    // 1. Warm desk surface peeking outside the cutting mat corners (subtle margin)
    ctx.fillStyle = '#D5B88E';
    ctx.fillRect(0, 0, W, H);

    // 2. Main Self-Healing Viridian Cutting Mat (#1B4D3E)
    const padX = 12;
    const padY = 12;
    const matW = W - padX * 2;
    const matH = H - padY * 2;

    const matGrad = ctx.createRadialGradient(W * 0.5, H * 0.44, 120, W * 0.5, H * 0.5, 760);
    matGrad.addColorStop(0, '#225F4D');
    matGrad.addColorStop(0.65, '#1B4D3E');
    matGrad.addColorStop(1, '#143B30');
    ctx.fillStyle = matGrad;
    ctx.fillRect(padX, padY, matW, matH);

    // Crisp mat outer bevel border
    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 2;
    ctx.strokeRect(padX, padY, matW, matH);

    // 3. Subtle matte PVC / kraft paper grain stipple (deterministic, baked once)
    ctx.fillStyle = 'rgba(250, 247, 240, 0.032)';
    let seed = 1337;
    for (let i = 0; i < 900; i += 1) {
      seed = (seed * 16807) % 2147483647;
      const gx = padX + (seed % matW);
      seed = (seed * 16807) % 2147483647;
      const gy = padY + (seed % matH);
      ctx.fillRect(gx, gy, 2, 2);
    }

    // 4. Cutting mat metric/inch grid (48px major, 12px minor ticks)
    const gridLeft = 64;
    const gridRight = W - 64;
    const gridTop = 52;
    const gridBottom = H - 52;
    const step = 48;

    // Minor 12px hairlines
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = gridLeft; x <= gridRight; x += 12) {
      ctx.moveTo(x + 0.5, gridTop);
      ctx.lineTo(x + 0.5, gridBottom);
    }
    for (let y = gridTop; y <= gridBottom; y += 12) {
      ctx.moveTo(gridLeft, y + 0.5);
      ctx.lineTo(gridRight, y + 0.5);
    }
    ctx.stroke();

    // Major 48px crisp white grid lines
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.28)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let x = gridLeft; x <= gridRight; x += step) {
      ctx.moveTo(x + 0.5, gridTop);
      ctx.lineTo(x + 0.5, gridBottom);
    }
    for (let y = gridTop; y <= gridBottom; y += step) {
      ctx.moveTo(gridLeft, y + 0.5);
      ctx.lineTo(gridRight, y + 0.5);
    }
    ctx.stroke();

    // Outer technical grid frame
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.62)';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(gridLeft, gridTop, gridRight - gridLeft, gridBottom - gridTop);

    // Subtle 45-degree cutting guide lines at bottom-left and bottom-right
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.16)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(gridLeft, gridBottom);
    ctx.lineTo(gridLeft + 240, gridBottom - 240);
    ctx.moveTo(gridRight, gridBottom);
    ctx.lineTo(gridRight - 240, gridBottom - 240);
    ctx.stroke();
    ctx.restore();

    // 5. Numbered Ruler Borders (1..12 vertical on left/right, 1..24 horizontal)
    ctx.fillStyle = 'rgba(250, 247, 240, 0.72)';
    ctx.font = 'bold 11px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Vertical 1..12 ticks (bottom to top, matching drafting mat reference!)
    const rowCount = 12;
    for (let r = 1; r <= rowCount; r += 1) {
      const y = gridBottom - (r - 0.5) * ((gridBottom - gridTop) / rowCount);
      ctx.fillText(String(r), gridLeft - 18, y);
      ctx.fillText(String(r), gridRight + 18, y);
      // Small border tick marks
      ctx.strokeStyle = 'rgba(250, 247, 240, 0.5)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gridLeft - 7, y);
      ctx.lineTo(gridLeft, y);
      ctx.moveTo(gridRight, y);
      ctx.lineTo(gridRight + 7, y);
      ctx.stroke();
    }

    // Horizontal cm ticks along top & bottom border
    let colIdx = 1;
    for (let x = gridLeft + step * 0.5; x < gridRight; x += step) {
      ctx.fillText(String(colIdx), x, gridTop - 14);
      ctx.fillText(String(colIdx), x, gridBottom + 14);
      colIdx += 1;
    }

    // 6. Diagonal Brushed-Aluminum Architect's Ruler (Top-Left)
    ctx.save();
    ctx.translate(48, 178);
    ctx.rotate(-0.56);

    // Drop shadow
    ctx.fillStyle = 'rgba(15, 23, 20, 0.34)';
    ctx.fillRect(-130, 8, 360, 42);

    // Brushed aluminum body
    const metalGrad = ctx.createLinearGradient(0, 0, 0, 42);
    metalGrad.addColorStop(0, '#E7E9ED');
    metalGrad.addColorStop(0.45, '#CFD4DC');
    metalGrad.addColorStop(0.55, '#B7BEC8');
    metalGrad.addColorStop(1, '#DCE0E6');
    ctx.fillStyle = metalGrad;
    ctx.fillRect(-130, 0, 360, 42);
    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 2;
    ctx.strokeRect(-130, 0, 360, 42);

    // Etched ruler tick marks
    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let tx = -110; tx <= 215; tx += 8) {
      const major = (tx + 110) % 40 === 0;
      const tickLen = major ? 15 : 8;
      ctx.moveTo(tx, 42);
      ctx.lineTo(tx, 42 - tickLen);
    }
    ctx.stroke();

    ctx.fillStyle = '#1B1B1B';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    for (let n = 0; n <= 7; n += 1) {
      ctx.fillText(String(n + 1), -110 + n * 40, 20);
    }
    ctx.restore();

    // 7. Wooden Hexagonal Drafting Pencil (Top-Right)
    ctx.save();
    ctx.translate(1206, 178);
    ctx.rotate(0.72);

    // Drop shadow
    ctx.fillStyle = 'rgba(15, 23, 20, 0.34)';
    ctx.fillRect(0, 7, 155, 16);

    // Sharpened cedar cone
    ctx.beginPath();
    ctx.moveTo(-30, 8);
    ctx.lineTo(0, 0);
    ctx.lineTo(0, 16);
    ctx.closePath();
    ctx.fillStyle = '#E3C598';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#1B1B1B';
    ctx.stroke();

    // Graphite tip
    ctx.beginPath();
    ctx.moveTo(-30, 8);
    ctx.lineTo(-19, 5);
    ctx.lineTo(-19, 11);
    ctx.closePath();
    ctx.fillStyle = '#2B2E34';
    ctx.fill();

    // Lacquered dark-charcoal/mustard barrel (hex facets)
    ctx.fillStyle = '#3B3F46';
    ctx.fillRect(0, 0, 150, 16);
    ctx.fillStyle = '#535862';
    ctx.fillRect(0, 4, 150, 7);
    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(0, 0, 150, 16);
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}
