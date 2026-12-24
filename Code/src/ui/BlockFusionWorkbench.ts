/**
 * TENFOLD — Right Binder Page: Ten-Block Fusion & Evolution Lab
 * Pre-allocates 10 Unit-Mite magnetic dock slots, SVG golden magnetic flux lines,
 * segmented [10] Rodtower-10 bar, [F] Fuse keycap, and Save Transfer strip.
 */

import type { TenfoldSaveData } from '../contracts/tenfold.types.ts';

export interface BlockFusionCallbacks {
  onFuseUnitMites: () => void;
  onExportSave: () => string;
  onImportSave: (jsonText: string) => { ok: boolean; message: string };
  onToggleCozy: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function pad2(n: number): string {
  const c = Math.max(0, Math.floor(n));
  return c < 10 ? `0${c}` : String(c);
}

export class BlockFusionWorkbench {
  private readonly callbacks: BlockFusionCallbacks;

  private readonly countBadgeEl: HTMLSpanElement;
  private readonly miteCubes: HTMLDivElement[] = [];
  private readonly fluxSvgEl: SVGSVGElement;
  private readonly rodSegments: HTMLSpanElement[] = [];
  private readonly rodStatusEl: HTMLSpanElement;
  private readonly fuseBtn: HTMLButtonElement;
  private readonly fusionCountEl: HTMLSpanElement;

  // Save Transfer & Cozy Hardware Strip
  private readonly cozyBtn: HTMLButtonElement;
  private readonly cozyLabelEl: HTMLSpanElement;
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

    // Page header
    const header = document.createElement('div');
    header.className = 'tf-workbench-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'tf-workbench-title-wrap';
    const kicker = document.createElement('span');
    kicker.className = 'tf-page-kicker';
    kicker.textContent = 'BASE-10 MAGNETIC BENCH';
    const title = document.createElement('h3');
    title.className = 'tf-workbench-title';
    title.textContent = 'TEN-BLOCK FUSION & EVOLUTION LAB';
    titleWrap.append(kicker, title);

    this.countBadgeEl = document.createElement('span');
    this.countBadgeEl.className = 'tf-mite-badge';
    this.countBadgeEl.textContent = '00 / 10 MITES';

    header.append(titleWrap, this.countBadgeEl);

    // 10-Unit Magnetic Dock (2 rows of 5 beechwood/amber [1] cubes)
    const dockFrame = document.createElement('div');
    dockFrame.className = 'tf-fusion-dock';

    const dockCaption = document.createElement('div');
    dockCaption.className = 'tf-dock-caption';
    const capLeft = document.createElement('span');
    capLeft.textContent = 'UNIT-MITE [1] TEN-FRAME DOCK';
    this.fusionCountEl = document.createElement('span');
    this.fusionCountEl.className = 'tf-fusion-count';
    this.fusionCountEl.textContent = 'WELDS: 00';
    dockCaption.append(capLeft, this.fusionCountEl);

    const cubeGrid = document.createElement('div');
    cubeGrid.className = 'tf-mite-grid';
    for (let i = 0; i < 10; i += 1) {
      const cube = document.createElement('div');
      cube.className = 'tf-mite-cube';
      const face = document.createElement('span');
      face.className = 'tf-mite-face';
      face.textContent = '1';
      const idx = document.createElement('span');
      idx.className = 'tf-mite-idx';
      idx.textContent = `#${i + 1}`;
      cube.append(face, idx);
      cubeGrid.appendChild(cube);
      this.miteCubes.push(cube);
    }

    dockFrame.append(dockCaption, cubeGrid);

    // Crisp SVG Golden Magnetic Flux Lines converging onto Rodtower-10
    this.fluxSvgEl = this.createFluxSvg();

    // Segmented [10] RODTOWER-10 Bar
    const rodCard = document.createElement('div');
    rodCard.className = 'tf-rodtower-card';

    const rodHeader = document.createElement('div');
    rodHeader.className = 'tf-rodtower-header';
    const rodName = document.createElement('span');
    rodName.className = 'tf-rodtower-name';
    rodName.textContent = '[10] RODTOWER-10 TARGET';
    this.rodStatusEl = document.createElement('span');
    this.rodStatusEl.className = 'tf-rodtower-status';
    this.rodStatusEl.textContent = 'COLLECT 10 UNIT-MITES';
    rodHeader.append(rodName, this.rodStatusEl);

    const rodBar = document.createElement('div');
    rodBar.className = 'tf-rodtower-bar';
    for (let n = 1; n <= 10; n += 1) {
      const seg = document.createElement('span');
      seg.className = 'tf-rod-seg';
      seg.textContent = String(n);
      seg.style.backgroundColor = `var(--tf-block-${n})`;
      rodBar.appendChild(seg);
      this.rodSegments.push(seg);
    }

    this.fuseBtn = document.createElement('button');
    this.fuseBtn.type = 'button';
    this.fuseBtn.className = 'tf-keycap tf-fuse-lab-btn';
    this.fuseBtn.textContent = '[F] FUSE TO 10 · WELD RODTOWER-10';
    this.fuseBtn.disabled = true;
    this.fuseBtn.addEventListener('click', () => {
      if (this.canFuse) {
        this.callbacks.onFuseUnitMites();
      }
    });

    rodCard.append(rodHeader, rodBar, this.fuseBtn);

    // Save Persistence & Transfer Hardware Strip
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
    exportBtn.textContent = 'EXPORT SAVE JSON';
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

    btnRow.append(exportBtn, importFileBtn, pasteToggleBtn, this.cozyBtn);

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

    root.append(header, dockFrame, this.fluxSvgEl, rodCard, transferStrip);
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
      this.miteCubes[i].classList.toggle('is-lit', i < litCount);
      this.miteCubes[i].classList.toggle('is-charged', this.canFuse);
    }

    this.fluxSvgEl.classList.toggle('is-charged', this.canFuse);

    for (let i = 0; i < 10; i += 1) {
      this.rodSegments[i].classList.toggle('is-lit', i < litCount);
      this.rodSegments[i].classList.toggle('is-charged', this.canFuse);
    }

    const rodOwned = Boolean(save.folio.rodtower10?.captured);
    if (this.canFuse) {
      this.rodStatusEl.textContent = '10/10 READY TO WELD!';
    } else if (rodOwned) {
      this.rodStatusEl.textContent = `UNLOCKED · NEED ${10 - litCount} MORE FOR NEXT`;
    } else {
      this.rodStatusEl.textContent = `COLLECT ${10 - litCount} MORE UNIT-MITES`;
    }

    this.fuseBtn.disabled = !this.canFuse;
    this.fuseBtn.classList.toggle('is-ready', this.canFuse);

    this.cozyBtn.classList.toggle('is-on', save.cozyMode);
    this.cozyBtn.setAttribute('aria-pressed', String(save.cozyMode));
    this.cozyLabelEl.textContent = save.cozyMode ? 'COZY ON' : 'COZY OFF';
  }

  public triggerFuseShortcut(): void {
    if (this.canFuse) {
      this.callbacks.onFuseUnitMites();
    }
  }

  private createFluxSvg(): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'tf-flux-svg');
    svg.setAttribute('viewBox', '0 0 360 44');
    svg.setAttribute('aria-hidden', 'true');

    const startXs = [36, 108, 180, 252, 324];
    for (let i = 0; i < startXs.length; i += 1) {
      const sx = startXs[i];
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute(
        'd',
        `M ${sx} 2 C ${sx} 24, 180 16, 180 40`
      );
      path.setAttribute('class', 'tf-flux-line');
      svg.appendChild(path);
    }

    const node = document.createElementNS(SVG_NS, 'polygon');
    node.setAttribute('points', '172,33 188,33 180,43');
    node.setAttribute('class', 'tf-flux-arrow');
    svg.appendChild(node);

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
