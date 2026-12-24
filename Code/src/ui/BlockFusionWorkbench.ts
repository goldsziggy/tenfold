/**
 * TENFOLD — Right Binder Page: Ten-Block Fusion & Evolution Lab
 * Pre-allocates 10 Unit-Mite magnetic dock slots in an anodized Signal-Orange
 * aluminum tray, 10 luminous golden SVG magnetic flux filaments, a matching
 * beveled beechwood [1..10] Rodtower-10 receiver bar, 3 sculpted square PBT
 * keycaps, and the Save Transfer & Cozy hardware strip.
 */

import type { GradeLevel, TenfoldSaveData } from '../contracts/tenfold.types.ts';
import { getGradeProfile, normalizeGradeLevel } from '../engine/progression/GradeDifficulty.ts';

export interface BlockFusionCallbacks {
  onFuseUnitMites: () => void;
  onExportSave: () => string;
  onImportSave: (jsonText: string) => { ok: boolean; message: string };
  onToggleCozy: () => void;
  onGradeChange?: (gradeLevel: GradeLevel) => void;
  onFlipCard?: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function pad2(n: number): string {
  const c = Math.max(0, Math.floor(n));
  return c < 10 ? `0${c}` : String(c);
}

function appendTrayRivets(parent: HTMLElement): void {
  const pos = ['tl', 'tr', 'bl', 'br'] as const;
  for (let i = 0; i < pos.length; i += 1) {
    const rivet = document.createElement('span');
    rivet.className = `tf-tray-rivet tf-rivet-${pos[i]}`;
    rivet.setAttribute('aria-hidden', 'true');
    parent.appendChild(rivet);
  }
}

export class BlockFusionWorkbench {
  private readonly callbacks: BlockFusionCallbacks;

  private readonly countBadgeEl: HTMLSpanElement;
  private readonly miteCubes: HTMLDivElement[] = [];
  private readonly fluxSvgEl: SVGSVGElement;
  private readonly fluxGroups: SVGGElement[] = [];
  private readonly rodSegments: HTMLSpanElement[] = [];
  private readonly dockStatusValEl: HTMLSpanElement;
  private readonly fuseBtn: HTMLButtonElement;
  private readonly fusionCountEl: HTMLSpanElement;

  // Save Transfer & Cozy Hardware Strip
  private readonly cozyBtn: HTMLButtonElement;
  private readonly cozyLabelEl: HTMLSpanElement;
  private readonly gradeSliderEl: HTMLInputElement;
  private readonly gradeBadgeEl: HTMLSpanElement;
  private readonly transferStatusEl: HTMLSpanElement;
  private readonly fileInputEl: HTMLInputElement;
  private readonly pasteDrawerEl: HTMLDivElement;
  private readonly pasteTextareaEl: HTMLTextAreaElement;

  private canFuse = false;

  constructor(container: HTMLElement, callbacks: BlockFusionCallbacks) {
    this.callbacks = callbacks;
    container.textContent = '';

    const root = document.createElement('div');
    root.className = 'tf-workbench';

    // Page header matching archival folio style
    const header = document.createElement('div');
    header.className = 'tf-workbench-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'tf-workbench-title-wrap';
    const title = document.createElement('h3');
    title.className = 'tf-workbench-title';
    title.textContent = 'TEN-BLOCK FUSION & EVOLUTION LAB';
    const subtitle = document.createElement('span');
    subtitle.className = 'tf-page-kicker';
    subtitle.textContent = 'MAGNETIC BLOCK SYNTHESIS & EVOLUTION WORKSPACE';
    titleWrap.append(title, subtitle);

    this.countBadgeEl = document.createElement('span');
    this.countBadgeEl.className = 'tf-mite-badge';
    this.countBadgeEl.textContent = '00 / 10 MITES';

    header.append(titleWrap, this.countBadgeEl);

    // Core Fusion Stage (Anodized Orange Tray + Luminous Flux + Beechwood Rodtower-10)
    const stage = document.createElement('div');
    stage.className = 'tf-fusion-stage';

    // 1. Warm Anodized Signal-Orange Aluminum 10-Unit Magnetic Tray
    const dockFrame = document.createElement('div');
    dockFrame.className = 'tf-fusion-dock';
    appendTrayRivets(dockFrame);

    const rulerStrip = document.createElement('div');
    rulerStrip.className = 'tf-tray-ruler';
    rulerStrip.setAttribute('aria-hidden', 'true');

    const cubeGrid = document.createElement('div');
    cubeGrid.className = 'tf-mite-grid';
    for (let i = 0; i < 10; i += 1) {
      const cube = document.createElement('div');
      cube.className = 'tf-mite-cube';
      const inner = document.createElement('span');
      inner.className = 'tf-mite-face';
      inner.textContent = '1';
      cube.appendChild(inner);
      cubeGrid.appendChild(cube);
      this.miteCubes.push(cube);
    }

    dockFrame.append(rulerStrip, cubeGrid);

    // 2. Luminous Curved Golden Magnetic Flux Filaments (10 individual curves)
    this.fluxSvgEl = this.createFluxSvg();

    // 3. Matching Warm-Orange-Trimmed Beveled Beechwood [1..10] RODTOWER-10 Bar
    const rodTray = document.createElement('div');
    rodTray.className = 'tf-rodtower-tray';
    appendTrayRivets(rodTray);

    const rodBar = document.createElement('div');
    rodBar.className = 'tf-rodtower-bar';
    for (let n = 1; n <= 10; n += 1) {
      const seg = document.createElement('span');
      seg.className = 'tf-rod-seg';
      seg.textContent = String(n);
      rodBar.appendChild(seg);
      this.rodSegments.push(seg);
    }
    rodTray.appendChild(rodBar);

    // 4. Crisp Equation Caption: 10 × [1] UNIT-MITE → [10] RODTOWER-10
    const eqRow = document.createElement('div');
    eqRow.className = 'tf-fusion-equation';

    const eqLeft = document.createElement('span');
    eqLeft.textContent = '10 ×';
    const tok1 = document.createElement('span');
    tok1.className = 'tf-eq-box';
    tok1.textContent = '1';
    const eqMid = document.createElement('span');
    eqMid.textContent = 'UNIT-MITE  →';
    const tok10 = document.createElement('span');
    tok10.className = 'tf-eq-box tf-eq-box-ten';
    tok10.textContent = '10';
    const eqRight = document.createElement('span');
    eqRight.textContent = 'RODTOWER-10';

    eqRow.append(eqLeft, tok1, eqMid, tok10, eqRight);

    stage.append(dockFrame, this.fluxSvgEl, rodTray, eqRow);

    // 5. Lower Telemetry + 3 Chunky Sculpted Square PBT Keycaps
    const controlsDeck = document.createElement('div');
    controlsDeck.className = 'tf-lab-controls';

    const leftMeta = document.createElement('div');
    leftMeta.className = 'tf-lab-meta tf-lab-meta-left';
    const sinkTitle = document.createElement('span');
    sinkTitle.className = 'tf-lab-meta-head';
    sinkTitle.textContent = 'SINK TARGET:';
    const sinkLine1 = document.createElement('span');
    sinkLine1.textContent = '10 UNITS';
    const sinkLine2 = document.createElement('span');
    sinkLine2.textContent = '(1 TEN / 0 ONES)';
    this.fusionCountEl = document.createElement('span');
    this.fusionCountEl.className = 'tf-fusion-count';
    this.fusionCountEl.textContent = 'WELDS: 00';
    leftMeta.append(sinkTitle, sinkLine1, sinkLine2, this.fusionCountEl);

    const keycapTrio = document.createElement('div');
    keycapTrio.className = 'tf-lab-keycap-trio';

    const snapKey = this.createLabKeycap('[0-9]', 'SNAP BLOCK', 'tf-lab-key tf-lab-key-putty');
    snapKey.addEventListener('click', () => {
      this.transferStatusEl.textContent = 'CAPTURE UNIT-MITES IN ZONE 1 TO FILL DOCK';
    });

    this.fuseBtn = this.createLabKeycap('[F]', 'FUSE TO 10', 'tf-lab-key tf-lab-key-charcoal');
    this.fuseBtn.disabled = true;
    this.fuseBtn.addEventListener('click', () => {
      if (this.canFuse) {
        this.callbacks.onFuseUnitMites();
      }
    });

    const flipKey = this.createLabKeycap('[TAB]', 'FLIP CARD', 'tf-lab-key tf-lab-key-orange');
    flipKey.addEventListener('click', () => {
      if (this.callbacks.onFlipCard) {
        this.callbacks.onFlipCard();
      }
    });

    keycapTrio.append(snapKey, this.fuseBtn, flipKey);

    const rightMeta = document.createElement('div');
    rightMeta.className = 'tf-lab-meta tf-lab-meta-right';
    const dockHead = document.createElement('span');
    dockHead.className = 'tf-lab-meta-head';
    dockHead.textContent = 'MAGNETIC DOCK:';
    this.dockStatusValEl = document.createElement('span');
    this.dockStatusValEl.className = 'tf-dock-status-val';
    this.dockStatusValEl.textContent = 'CHARGING';
    const calibNote = document.createElement('span');
    calibNote.className = 'tf-calib-note';
    calibNote.textContent = 'CALIBRATION: OK';
    rightMeta.append(dockHead, this.dockStatusValEl, calibNote);

    controlsDeck.append(leftMeta, keycapTrio, rightMeta);

    // 6. Save Persistence & Accessibility Hardware Strip
    const transferStrip = document.createElement('div');
    transferStrip.className = 'tf-transfer-strip';

    const stripHeader = document.createElement('div');
    stripHeader.className = 'tf-transfer-header';
    const stripTitle = document.createElement('span');
    stripTitle.className = 'tf-transfer-title';
    stripTitle.textContent = 'STUDIO PERSISTENCE & ACCESSIBILITY';
    this.transferStatusEl = document.createElement('span');
    this.transferStatusEl.className = 'tf-transfer-status';
    this.transferStatusEl.textContent = 'LOCAL STORAGE ACTIVE';
    stripHeader.append(stripTitle, this.transferStatusEl);

    const btnRow = document.createElement('div');
    btnRow.className = 'tf-transfer-actions';

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'tf-micro-key tf-transfer-btn';
    exportBtn.textContent = 'EXPORT JSON';
    exportBtn.addEventListener('click', () => this.handleExport());

    const importFileBtn = document.createElement('button');
    importFileBtn.type = 'button';
    importFileBtn.className = 'tf-micro-key tf-transfer-btn';
    importFileBtn.textContent = 'IMPORT FILE';
    importFileBtn.addEventListener('click', () => this.fileInputEl.click());

    const pasteToggleBtn = document.createElement('button');
    pasteToggleBtn.type = 'button';
    pasteToggleBtn.className = 'tf-micro-key tf-transfer-btn';
    pasteToggleBtn.textContent = 'PASTE JSON';
    pasteToggleBtn.addEventListener('click', () => {
      this.pasteDrawerEl.hidden = !this.pasteDrawerEl.hidden;
      if (!this.pasteDrawerEl.hidden) {
        this.pasteTextareaEl.focus();
      }
    });

    this.cozyBtn = document.createElement('button');
    this.cozyBtn.type = 'button';
    this.cozyBtn.className = 'tf-hw-switch tf-transfer-cozy';
    this.cozyBtn.setAttribute('aria-pressed', 'false');
    const cTrack = document.createElement('span');
    cTrack.className = 'tf-switch-track';
    const cThumb = document.createElement('span');
    cThumb.className = 'tf-switch-thumb';
    cTrack.appendChild(cThumb);
    this.cozyLabelEl = document.createElement('span');
    this.cozyLabelEl.className = 'tf-switch-label';
    this.cozyLabelEl.textContent = 'COZY OFF';
    this.cozyBtn.append(cTrack, this.cozyLabelEl);
    this.cozyBtn.addEventListener('click', () => this.callbacks.onToggleCozy());

    const gradeWrap = document.createElement('label');
    gradeWrap.className = 'tf-grade-slider-wrap tf-folio-grade-wrap';
    gradeWrap.title = 'Slide math difficulty from Grade 1 to Grade 3';

    this.gradeBadgeEl = document.createElement('span');
    this.gradeBadgeEl.className = 'tf-grade-pill';
    this.gradeBadgeEl.textContent = 'G1';

    this.gradeSliderEl = document.createElement('input');
    this.gradeSliderEl.type = 'range';
    this.gradeSliderEl.id = 'folio-grade-slider';
    this.gradeSliderEl.className = 'tf-grade-range';
    this.gradeSliderEl.min = '1';
    this.gradeSliderEl.max = '3';
    this.gradeSliderEl.step = '0.5';
    this.gradeSliderEl.value = '1';
    this.gradeSliderEl.setAttribute('aria-label', 'Folio Grade Level Slider (Grade 1 to Grade 3)');
    this.gradeSliderEl.addEventListener('input', () => {
      const next = normalizeGradeLevel(Number(this.gradeSliderEl.value));
      const profile = getGradeProfile(next);
      this.gradeBadgeEl.textContent = profile.shortLabel;
      this.transferStatusEl.textContent = `${profile.label.toUpperCase()} · ${profile.arrayUnlocked ? '[× ARRAY] ACTIVE' : 'STANDARD'}`;
      this.callbacks.onGradeChange?.(next);
    });
    gradeWrap.append(this.gradeBadgeEl, this.gradeSliderEl);

    btnRow.append(exportBtn, importFileBtn, pasteToggleBtn, gradeWrap, this.cozyBtn);

    // Hidden file input
    this.fileInputEl = document.createElement('input');
    this.fileInputEl.type = 'file';
    this.fileInputEl.accept = '.json,application/json';
    this.fileInputEl.hidden = true;
    this.fileInputEl.addEventListener('change', () => this.handleFileImport());

    // Compact paste JSON drawer
    this.pasteDrawerEl = document.createElement('div');
    this.pasteDrawerEl.className = 'tf-paste-drawer';
    this.pasteDrawerEl.hidden = true;

    this.pasteTextareaEl = document.createElement('textarea');
    this.pasteTextareaEl.className = 'tf-paste-textarea';
    this.pasteTextareaEl.rows = 3;
    this.pasteTextareaEl.placeholder = 'Paste TENFOLD save JSON here...';
    this.pasteTextareaEl.setAttribute('aria-label', 'Import Save JSON');

    const pasteActions = document.createElement('div');
    pasteActions.className = 'tf-paste-actions';
    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'tf-micro-key tf-paste-apply';
    applyBtn.textContent = 'LOAD JSON';
    applyBtn.addEventListener('click', () => this.handlePasteApply());

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'tf-micro-key';
    cancelBtn.textContent = 'CANCEL';
    cancelBtn.addEventListener('click', () => {
      this.pasteDrawerEl.hidden = true;
    });

    pasteActions.append(applyBtn, cancelBtn);
    this.pasteDrawerEl.append(this.pasteTextareaEl, pasteActions);

    transferStrip.append(
      stripHeader,
      btnRow,
      this.fileInputEl,
      this.pasteDrawerEl
    );

    root.append(header, stage, controlsDeck, transferStrip);
    container.appendChild(root);
  }

  public update(save: TenfoldSaveData): void {
    const owned = Math.max(0, Math.floor(save.unitMiteCount));
    const litCount = Math.min(10, owned);
    this.canFuse = owned >= 10;

    this.countBadgeEl.textContent = `${pad2(owned)} / 10 MITES`;
    this.countBadgeEl.classList.toggle('is-ready', this.canFuse);
    this.fusionCountEl.textContent = `WELDS: ${pad2(save.stats.base10Fusions)}`;

    for (let i = 0; i < 10; i += 1) {
      const isLit = i < litCount;
      this.miteCubes[i].classList.toggle('is-lit', isLit);
      this.miteCubes[i].classList.toggle('is-charged', this.canFuse);
      this.fluxGroups[i].classList.toggle('is-lit', isLit);
      this.fluxGroups[i].classList.toggle('is-charged', this.canFuse);
    }

    this.fluxSvgEl.classList.toggle('is-charged', this.canFuse);

    for (let i = 0; i < 10; i += 1) {
      this.rodSegments[i].classList.toggle('is-lit', i < litCount);
      this.rodSegments[i].classList.toggle('is-charged', this.canFuse);
    }

    const rodOwned = Boolean(save.folio.rodtower10?.captured);
    if (this.canFuse) {
      this.dockStatusValEl.textContent = 'READY TO FUSE';
      this.dockStatusValEl.classList.add('is-ready');
    } else if (rodOwned) {
      this.dockStatusValEl.textContent = `NEED ${10 - litCount} MORE`;
      this.dockStatusValEl.classList.remove('is-ready');
    } else {
      this.dockStatusValEl.textContent = `${litCount}/10 CHARGING`;
      this.dockStatusValEl.classList.remove('is-ready');
    }

    this.fuseBtn.disabled = !this.canFuse;
    this.fuseBtn.classList.toggle('is-ready', this.canFuse);

    this.cozyBtn.classList.toggle('is-on', save.cozyMode);
    this.cozyBtn.setAttribute('aria-pressed', String(save.cozyMode));
    this.cozyLabelEl.textContent = save.cozyMode ? 'COZY ON' : 'COZY OFF';

    const gradeProfile = getGradeProfile(save.gradeLevel);
    this.gradeSliderEl.value = String(gradeProfile.gradeLevel);
    this.gradeBadgeEl.textContent = gradeProfile.shortLabel;
    this.gradeBadgeEl.classList.toggle('is-high', gradeProfile.gradeLevel >= 2.5);
  }

  public triggerFuseShortcut(): void {
    if (this.canFuse) {
      this.callbacks.onFuseUnitMites();
    }
  }

  private createLabKeycap(
    keyText: string,
    subText: string,
    className: string
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;

    const top = document.createElement('span');
    top.className = 'tf-lab-key-top';
    top.textContent = keyText;

    const sub = document.createElement('span');
    sub.className = 'tf-lab-key-sub';
    sub.textContent = subText;

    btn.append(top, sub);
    return btn;
  }

  private createFluxSvg(): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'tf-flux-svg');
    svg.setAttribute('viewBox', '0 0 360 54');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');

    // 10 gracefully converging golden magnetic flux filaments from each [1] cube
    for (let i = 0; i < 10; i += 1) {
      const sx = 18 + i * 36;
      const tx = 135 + i * 10;
      const d = `M ${sx} 2 C ${sx} 30, ${tx} 22, ${tx} 52`;

      const group = document.createElementNS(SVG_NS, 'g');
      group.setAttribute('class', 'tf-flux-strand');

      const glow = document.createElementNS(SVG_NS, 'path');
      glow.setAttribute('d', d);
      glow.setAttribute('class', 'tf-flux-glow');

      const core = document.createElementNS(SVG_NS, 'path');
      core.setAttribute('d', d);
      core.setAttribute('class', 'tf-flux-core');

      const sparkTop = document.createElementNS(SVG_NS, 'circle');
      sparkTop.setAttribute('cx', String(sx));
      sparkTop.setAttribute('cy', '3');
      sparkTop.setAttribute('r', '2.5');
      sparkTop.setAttribute('class', 'tf-flux-node');

      const sparkBot = document.createElementNS(SVG_NS, 'circle');
      sparkBot.setAttribute('cx', String(tx));
      sparkBot.setAttribute('cy', '51');
      sparkBot.setAttribute('r', '2');
      sparkBot.setAttribute('class', 'tf-flux-node');

      group.append(glow, core, sparkTop, sparkBot);
      svg.appendChild(group);
      this.fluxGroups.push(group);
    }

    return svg;
  }

  private handleExport(): void {
    const json = this.callbacks.onExportSave();
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tenfold-save.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // Fallback handled by clipboard / status message below
    }

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard.writeText(json).catch(() => {});
    }
    this.transferStatusEl.textContent = 'EXPORTED tenfold-save.json';
  }

  private handleFileImport(): void {
    const file = this.fileInputEl.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = this.callbacks.onImportSave(text);
      this.transferStatusEl.textContent = res.message.toUpperCase();
      this.fileInputEl.value = '';
    };
    reader.onerror = () => {
      this.transferStatusEl.textContent = 'FILE READ FAILED';
      this.fileInputEl.value = '';
    };
    reader.readAsText(file);
  }

  private handlePasteApply(): void {
    const text = this.pasteTextareaEl.value.trim();
    if (!text) {
      this.transferStatusEl.textContent = 'PASTE JSON FIRST';
      return;
    }
    const res = this.callbacks.onImportSave(text);
    this.transferStatusEl.textContent = res.message.toUpperCase();
    if (res.ok) {
      this.pasteTextareaEl.value = '';
      this.pasteDrawerEl.hidden = true;
    }
  }
}
