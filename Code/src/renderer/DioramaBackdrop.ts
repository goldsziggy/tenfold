/**
 * Offscreen-cached static viridian cutting mat backdrop (`1280x800`) matching `02_opten_battle.jpg`.
 * Pre-bakes warm radial studio desk-lamp lighting, perspective double-weight drafting grid,
 * micro-grain stipple, 1..12 ruler border, beveled brushed-aluminum architect's ruler (top-left),
 * and hexagonal yellow-cedar graphite pencil (top-right) so runtime draw cost is 1 drawImage().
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

    // 1. Subtle warm beechwood studio desk margin visible along the top edge
    const deskGrad = ctx.createLinearGradient(0, 0, W, 42);
    deskGrad.addColorStop(0, '#E6D6BE');
    deskGrad.addColorStop(0.5, '#D8C3A4');
    deskGrad.addColorStop(1, '#C7AD8B');
    ctx.fillStyle = deskGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Self-Healing Viridian Cutting Mat (#1B4D3E) with warm studio desk-lamp lighting
    const matTop = 28;
    const matGrad = ctx.createRadialGradient(W * 0.5, H * 0.42, 80, W * 0.5, H * 0.48, 790);
    matGrad.addColorStop(0, '#2A6D58');
    matGrad.addColorStop(0.38, '#215B49');
    matGrad.addColorStop(0.72, '#1B4D3E');
    matGrad.addColorStop(1, '#11352B');
    ctx.fillStyle = matGrad;
    ctx.fillRect(0, matTop, W, H - matTop);

    // Subtle warm studio overhead lamp sheen from upper-left
    const lampGrad = ctx.createRadialGradient(W * 0.34, H * 0.22, 20, W * 0.42, H * 0.35, 580);
    lampGrad.addColorStop(0, 'rgba(255, 248, 220, 0.11)');
    lampGrad.addColorStop(0.55, 'rgba(255, 248, 220, 0.03)');
    lampGrad.addColorStop(1, 'rgba(255, 248, 220, 0)');
    ctx.fillStyle = lampGrad;
    ctx.fillRect(0, matTop, W, H - matTop);

    // Top mat bevel highlight & shadow lip against desk
    ctx.fillStyle = 'rgba(250, 247, 240, 0.14)';
    ctx.fillRect(0, matTop, W, 2);
    ctx.fillStyle = 'rgba(10, 28, 22, 0.45)';
    ctx.fillRect(0, matTop - 2, W, 2);

    // 3. Deterministic matte PVC micro-grain stipple (baked once)
    let seed = 1337;
    ctx.fillStyle = 'rgba(250, 247, 240, 0.036)';
    for (let i = 0; i < 1400; i += 1) {
      seed = (seed * 16807) % 2147483647;
      const gx = seed % W;
      seed = (seed * 16807) % 2147483647;
      const gy = matTop + (seed % (H - matTop));
      ctx.fillRect(gx, gy, 1.6, 1.6);
    }
    ctx.fillStyle = 'rgba(8, 24, 18, 0.045)';
    for (let i = 0; i < 1100; i += 1) {
      seed = (seed * 16807) % 2147483647;
      const gx = seed % W;
      seed = (seed * 16807) % 2147483647;
      const gy = matTop + (seed % (H - matTop));
      ctx.fillRect(gx, gy, 1.8, 1.8);
    }

    // 4. Perspective Self-Healing Cutting Mat Drafting Grid (matching 02_opten_battle.jpg)
    const topY = 58;
    const botY = 768;
    const topLeftX = 162;
    const topRightX = W - 162;
    const botLeftX = -22;
    const botRightX = W + 22;

    const cols = 24;
    const rows = 12;

    // Perspective row interpolation (subtle foreshortening near top)
    const rowY = (rIdx: number): number => {
      const t = rIdx / rows;
      const p = Math.pow(t, 1.14);
      return topY + (botY - topY) * p;
    };
    const rowLeftX = (rIdx: number): number => {
      const t = rIdx / rows;
      const p = Math.pow(t, 1.14);
      return topLeftX + (botLeftX - topLeftX) * p;
    };
    const rowRightX = (rIdx: number): number => {
      const t = rIdx / rows;
      const p = Math.pow(t, 1.14);
      return topRightX + (botRightX - topRightX) * p;
    };

    // Minor half-unit subdivisions (subtle crisp hairlines)
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.075)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let c = 0; c < cols; c += 1) {
      const u = (c + 0.5) / cols;
      const tx = topLeftX + (topRightX - topLeftX) * u;
      const bx = botLeftX + (botRightX - botLeftX) * u;
      ctx.moveTo(tx, topY);
      ctx.lineTo(bx, botY);
    }
    for (let r = 0; r < rows; r += 1) {
      const y = rowY(r + 0.5);
      const lx = rowLeftX(r + 0.5);
      const rx = rowRightX(r + 0.5);
      ctx.moveTo(lx, y);
      ctx.lineTo(rx, y);
    }
    ctx.stroke();

    // Standard 1cm white grid lines
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.23)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let c = 1; c < cols; c += 1) {
      if (c % 5 === 0) continue;
      const u = c / cols;
      const tx = topLeftX + (topRightX - topLeftX) * u;
      const bx = botLeftX + (botRightX - botLeftX) * u;
      ctx.moveTo(tx, topY);
      ctx.lineTo(bx, botY);
    }
    for (let r = 1; r < rows; r += 1) {
      if (r % 5 === 0) continue;
      const y = rowY(r);
      const lx = rowLeftX(r);
      const rx = rowRightX(r);
      ctx.moveTo(lx, y);
      ctx.lineTo(rx, y);
    }
    ctx.stroke();

    // Double-weight 5cm major grid lines (signature self-healing cutting mat weight!)
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.42)';
    ctx.lineWidth = 1.85;
    ctx.beginPath();
    for (let c = 5; c < cols; c += 5) {
      const u = c / cols;
      const tx = topLeftX + (topRightX - topLeftX) * u;
      const bx = botLeftX + (botRightX - botLeftX) * u;
      ctx.moveTo(tx, topY);
      ctx.lineTo(bx, botY);
    }
    for (let r = 5; r < rows; r += 5) {
      const y = rowY(r);
      const lx = rowLeftX(r);
      const rx = rowRightX(r);
      ctx.moveTo(lx, y);
      ctx.lineTo(rx, y);
    }
    ctx.stroke();

    // Crisp perspective outer drafting frame
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(topLeftX, topY);
    ctx.lineTo(topRightX, topY);
    ctx.lineTo(botRightX, botY);
    ctx.lineTo(botLeftX, botY);
    ctx.closePath();
    ctx.stroke();

    // Subtle 45-degree and 60-degree drafting guide diagonals at lower corners
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.16)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(rowLeftX(11.4), rowY(11.4));
    ctx.lineTo(rowLeftX(7.2) + 210, rowY(7.2));
    ctx.moveTo(rowRightX(11.4), rowY(11.4));
    ctx.lineTo(rowRightX(7.2) - 210, rowY(7.2));
    ctx.stroke();
    ctx.restore();

    // 5. Crisp Numbered Ruler Borders (1..12 along left & right slanted edges + fine ruler ticks)
    ctx.fillStyle = 'rgba(250, 247, 240, 0.78)';
    ctx.font = 'bold 11px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let r = 0; r < rows; r += 1) {
      const labelNum = rows - r; // 12 at top, 1 at bottom (matches 02_opten_battle.jpg!)
      const yMid = rowY(r + 0.5);
      const lxMid = rowLeftX(r + 0.5);
      const rxMid = rowRightX(r + 0.5);

      ctx.fillText(String(labelNum), lxMid - 18, yMid);
      ctx.fillText(String(labelNum), rxMid + 18, yMid);

      // Major & quarter tick marks along both outer edges
      ctx.strokeStyle = 'rgba(250, 247, 240, 0.52)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      for (let sub = 0; sub < 4; sub += 1) {
        const rf = r + sub * 0.25;
        const sy = rowY(rf);
        const slx = rowLeftX(rf);
        const srx = rowRightX(rf);
        const len = sub === 0 ? 8 : sub === 2 ? 6 : 3.5;
        ctx.moveTo(slx - len, sy);
        ctx.lineTo(slx, sy);
        ctx.moveTo(srx, sy);
        ctx.lineTo(srx + len, sy);
      }
      ctx.stroke();
    }

    // Subtle horizontal inch/cm indices along top border
    ctx.fillStyle = 'rgba(250, 247, 240, 0.54)';
    ctx.font = 'bold 9.5px "JetBrains Mono", Consolas, monospace';
    for (let c = 2; c < cols; c += 2) {
      const u = c / cols;
      const tx = topLeftX + (topRightX - topLeftX) * u;
      ctx.fillText(String(c), tx, topY - 11);
    }

    // 6. Beveled Brushed-Aluminum Architect's Ruler (Top-Left, matching 02_opten_battle.jpg)
    this.paintAluminumRuler(ctx);

    // 7. Hexagonal Yellow-Cedar Graphite Pencil (Top-Right, matching 02_opten_battle.jpg)
    this.paintDraftingPencil(ctx);

    // Subtle soft studio vignette around extreme corners for photograph depth
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.48, 420, W * 0.5, H * 0.5, 820);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(6, 18, 14, 0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, matTop, W, H - matTop);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private paintAluminumRuler(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.translate(42, 206);
    ctx.rotate(-0.56);

    const rx = -150;
    const rw = 365;
    const rh = 44;

    // Soft layered cast shadow onto cutting mat
    ctx.fillStyle = 'rgba(7, 24, 18, 0.22)';
    ctx.fillRect(rx + 4, 12, rw + 4, rh + 2);
    ctx.fillStyle = 'rgba(7, 24, 18, 0.36)';
    ctx.fillRect(rx + 2, 6, rw + 2, rh);

    // Main brushed-aluminum flat ridge (top half)
    const topMetal = ctx.createLinearGradient(0, 0, 0, 24);
    topMetal.addColorStop(0, '#EFF1F5');
    topMetal.addColorStop(0.5, '#D2D7E0');
    topMetal.addColorStop(1, '#B4BCC8');
    ctx.fillStyle = topMetal;
    ctx.fillRect(rx, 0, rw, 24);

    // Sloped measuring bevel (bottom half catches studio lamp light!)
    const bevelMetal = ctx.createLinearGradient(0, 24, 0, rh);
    bevelMetal.addColorStop(0, '#F8FAFC');
    bevelMetal.addColorStop(0.35, '#DFE4EC');
    bevelMetal.addColorStop(1, '#AEB6C2');
    ctx.fillStyle = bevelMetal;
    ctx.fillRect(rx, 24, rw, rh - 24);

    // Brushed aluminum horizontal micro-streaks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let sy = 3; sy < rh - 2; sy += 4) {
      ctx.moveTo(rx + 2, sy);
      ctx.lineTo(rx + rw - 2, sy);
    }
    ctx.stroke();

    // Crisp bevel crease line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(rx, 24.5);
    ctx.lineTo(rx + rw, 24.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(65, 74, 88, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rx, 23.2);
    ctx.lineTo(rx + rw, 23.2);
    ctx.stroke();

    // Precision etched mm / 0.5cm / 1cm ruler graduations
    ctx.strokeStyle = '#1E242B';
    ctx.beginPath();
    for (let i = 0; i <= 68; i += 1) {
      const tx = rx + 18 + i * 5;
      if (tx > rx + rw - 10) break;
      const isCm = i % 10 === 0;
      const isHalf = i % 5 === 0;
      const tickLen = isCm ? 15 : isHalf ? 10 : 6;
      ctx.lineWidth = isCm ? 1.4 : 0.9;
      ctx.moveTo(tx, rh);
      ctx.lineTo(tx, rh - tickLen);
    }
    ctx.stroke();

    // Crisp etched scale numerals
    ctx.fillStyle = '#1E242B';
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let cm = 0; cm <= 6; cm += 1) {
      const tx = rx + 18 + cm * 50;
      ctx.fillText(String(14 + cm), tx, 14);
    }

    // Crisp dark architectural ink outline
    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(rx, 0, rw, rh);

    ctx.restore();
  }

  private paintDraftingPencil(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.translate(1196, 198);
    ctx.rotate(0.72);

    const barrelLen = 112;
    const barrelH = 16;

    // Soft cast shadow onto the viridian cutting mat
    ctx.save();
    ctx.translate(4, 9);
    ctx.fillStyle = 'rgba(7, 24, 18, 0.34)';
    ctx.beginPath();
    ctx.moveTo(-34, barrelH * 0.5);
    ctx.lineTo(0, 0);
    ctx.lineTo(barrelLen + 34, 0);
    ctx.lineTo(barrelLen + 34, barrelH);
    ctx.lineTo(0, barrelH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Sharpened raw-cedar wood cone
    const coneGrad = ctx.createLinearGradient(0, 0, 0, barrelH);
    coneGrad.addColorStop(0, '#F0D7B0');
    coneGrad.addColorStop(0.55, '#DFBC8B');
    coneGrad.addColorStop(1, '#BA9160');
    ctx.beginPath();
    ctx.moveTo(-34, barrelH * 0.5);
    ctx.lineTo(2, 0);
    ctx.lineTo(2, barrelH);
    ctx.closePath();
    ctx.fillStyle = coneGrad;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#1B1B1B';
    ctx.stroke();

    // Sharp dark graphite lead cone + specular glint
    ctx.beginPath();
    ctx.moveTo(-34, barrelH * 0.5);
    ctx.lineTo(-20, 4.6);
    ctx.lineTo(-20, barrelH - 4.6);
    ctx.closePath();
    ctx.fillStyle = '#24272D';
    ctx.fill();
    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-31, barrelH * 0.5 - 0.8);
    ctx.lineTo(-21, 5.8);
    ctx.stroke();

    // Hexagonal yellow-cedar lacquered barrel (3 distinct lit/mid/shaded facets!)
    // Top bright facet
    ctx.fillStyle = '#F5D05B';
    ctx.fillRect(0, 0, barrelLen, 5);
    // Middle primary ochre facet
    ctx.fillStyle = '#E5A93C';
    ctx.fillRect(0, 5, barrelLen, 6);
    // Bottom shaded facet
    ctx.fillStyle = '#B87F24';
    ctx.fillRect(0, 11, barrelLen, 5);

    // Subtle facet divider grooves & scalloped lacquer edge
    ctx.strokeStyle = 'rgba(62, 39, 12, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, 5);
    ctx.lineTo(barrelLen, 5);
    ctx.moveTo(0, 11);
    ctx.lineTo(barrelLen, 11);
    ctx.stroke();

    // Gold stamped pencil grading text
    ctx.fillStyle = 'rgba(66, 42, 12, 0.55)';
    ctx.font = 'bold 6.5px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('TENFOLD · 2B', 20, 8.2);

    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 1.7;
    ctx.strokeRect(0, 0, barrelLen, barrelH);

    // Crimped brass metal ferrule
    const ferruleX = barrelLen;
    const ferruleW = 19;
    const ferruleGrad = ctx.createLinearGradient(0, 0, 0, barrelH);
    ferruleGrad.addColorStop(0, '#F3DF9E');
    ferruleGrad.addColorStop(0.45, '#CFA64C');
    ferruleGrad.addColorStop(1, '#8D6A23');
    ctx.fillStyle = ferruleGrad;
    ctx.fillRect(ferruleX, 0, ferruleW, barrelH);
    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(ferruleX, 0, ferruleW, barrelH);

    // Ferrule crimp bands
    ctx.strokeStyle = 'rgba(27, 27, 27, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(ferruleX + 5, 1);
    ctx.lineTo(ferruleX + 5, barrelH - 1);
    ctx.moveTo(ferruleX + 10, 1);
    ctx.lineTo(ferruleX + 10, barrelH - 1);
    ctx.moveTo(ferruleX + 14, 1);
    ctx.lineTo(ferruleX + 14, barrelH - 1);
    ctx.stroke();

    // Soft pink rubber eraser tip
    const eraserX = ferruleX + ferruleW;
    const eraserW = 16;
    const eraserGrad = ctx.createLinearGradient(0, 0, 0, barrelH);
    eraserGrad.addColorStop(0, '#F4B6B8');
    eraserGrad.addColorStop(0.55, '#E48C92');
    eraserGrad.addColorStop(1, '#BA666D');
    ctx.fillStyle = eraserGrad;
    ctx.beginPath();
    ctx.moveTo(eraserX, 0.5);
    ctx.lineTo(eraserX + eraserW - 4, 0.5);
    ctx.quadraticCurveTo(eraserX + eraserW, 0.5, eraserX + eraserW, 4.5);
    ctx.lineTo(eraserX + eraserW, barrelH - 4.5);
    ctx.quadraticCurveTo(eraserX + eraserW, barrelH - 0.5, eraserX + eraserW - 4, barrelH - 0.5);
    ctx.lineTo(eraserX, barrelH - 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1B1B1B';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.restore();
  }
}
