/**
 * TENFOLD — 3-Ring Archival Figura Folio Binder & Block-Fusion Workbench
 * Molded putty-white OP-TEN bezel housing an open #FAF7F0 dot-grid 3-ring binder
 * with 5 color-coded family tabs, portrait/cutout blueprint preview, countable 10-frame
 * stats, holographic Exact-Zero stamp, Squad Lead selector, and Ten-Block Fusion Lab.
 */

import type {
  FiguraBlueprint,
  FiguraFamily,
  GradeLevel,
  MathSkillTag,
  TenfoldSaveData,
} from '../contracts/tenfold.types.ts';
import {
  FIGURA_BLUEPRINTS,
  FIGURA_BY_ID,
  TOTAL_LOCKED_ROSTER,
} from '../data/zone1.manifest.ts';
import { BlockFusionWorkbench } from './BlockFusionWorkbench.ts';

export interface FiguraFolioCallbacks {
  onClose: () => void;
  onSetLead: (blueprintId: string) => void;
  onFuseUnitMites: () => void;
  onExportSave: () => string;
  onImportSave: (jsonText: string) => { ok: boolean; message: string };
  onToggleCozy: () => void;
  onGradeChange?: (gradeLevel: GradeLevel) => void;
}

const FAMILIES: readonly FiguraFamily[] = [
  'ORIGAMI',
  'TANGRAM',
  'DOMINO',
  'METROLOG',
  'TEN-BLOCK',
];

const FAMILY_RANGES: Record<FiguraFamily, string> = {
  ORIGAMI: 'FG-001..030',
  TANGRAM: 'FG-031..060',
  DOMINO: 'FG-061..090',
  METROLOG: 'FG-091..120',
  'TEN-BLOCK': 'FG-121..150',
};

const SKILL_LABELS: Record<MathSkillTag, string> = {
  subitize: 'SUBITIZING 1-10',
  bonds_to_10: 'NUMBER BONDS TO 10',
  even_odd: 'EVEN & ODD PAIRS',
  gap_counting: 'GAP COUNTING',
  place_value: 'BASE-10 PLACE VALUE',
  bridging_10: 'BRIDGING TEN',
  subtraction_diff: 'SUBTRACTION GAP',
  unbundling: 'UNBUNDLING TENS',
  arrays: 'MULTIPLICATION ARRAYS',
  clock_coins: 'CLOCKS & COINS',
  unit_fractions: 'UNIT FRACTIONS',
};

const MAX_ROSTER_SLOTS = 6;

interface RosterSlotNodes {
  btn: HTMLButtonElement;
  numEl: HTMLSpanElement;
  nameEl: HTMLSpanElement;
  badgeEl: HTMLSpanElement;
}

interface StatBarNodes {
  rowEl: HTMLDivElement;
  valueEl: HTMLSpanElement;
  pips: HTMLSpanElement[];
}

function pad3(n: number): string {
  const c = Math.max(0, Math.floor(n));
  if (c < 10) return `00${c}`;
  if (c < 100) return `0${c}`;
  return String(c);
}

function pad2(n: number): string {
  const c = Math.max(0, Math.floor(n));
  return c < 10 ? `0${c}` : String(c);
}

export class FiguraFolioBinder {
  private readonly container: HTMLElement;
  private readonly callbacks: FiguraFolioCallbacks;
  private readonly workbench: BlockFusionWorkbench;

  private readonly blueprintsByFamily: Record<FiguraFamily, FiguraBlueprint[]>;
  private readonly familyTabBtns = new Map<FiguraFamily, HTMLButtonElement>();
  private readonly rosterSlots: RosterSlotNodes[] = [];

  private readonly summaryCountEl: HTMLSpanElement;
  private readonly familyHeadingEl: HTMLSpanElement;
  private readonly familyRangeEl: HTMLSpanElement;

  // Selected Blueprint Card elements
  private readonly cardEl: HTMLDivElement;
  private readonly cardTitleEl: HTMLHeadingElement;
  private readonly cardGenusEl: HTMLSpanElement;
  private readonly cardCaptureModeEl: HTMLSpanElement;
  private readonly previewStageEl: HTMLDivElement;
  private readonly previewImgEl: HTMLImageElement;
  private readonly previewFallbackEl: HTMLSpanElement;
  private readonly skillTagEl: HTMLSpanElement;
  private readonly descEl: HTMLParagraphElement;
  private readonly capacityBar: StatBarNodes;
  private readonly tensionBar: StatBarNodes;
  private readonly accuracyBar: StatBarNodes;
  private readonly holoStampEl: HTMLDivElement;
  private readonly setLeadBtn: HTMLButtonElement;

  private activeFamily: FiguraFamily = 'METROLOG';
  private selectedBlueprintId = 'tapelash';
  private latestSave: TenfoldSaveData | null = null;
  private currentAssetId = '';
  private previewFallbackStage: 0 | 1 | 2 = 0;

  constructor(container: HTMLElement, callbacks: FiguraFolioCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.blueprintsByFamily = {
      ORIGAMI: [],
      TANGRAM: [],
      DOMINO: [],
      METROLOG: [],
      'TEN-BLOCK': [],
    };
    for (let i = 0; i < FIGURA_BLUEPRINTS.length; i += 1) {
      const bp = FIGURA_BLUEPRINTS[i];
      this.blueprintsByFamily[bp.family].push(bp);
    }

    this.container.textContent = '';
    this.container.hidden = true;

    // Outer molded putty-white desk plate with 4 recessed hex screws
    const chassis = document.createElement('div');
    chassis.className = 'tf-folio-chassis';

    const screwPos = ['tl', 'tr', 'bl', 'br'] as const;
    for (let i = 0; i < screwPos.length; i += 1) {
      const hex = document.createElement('span');
      hex.className = `tf-folio-screw tf-folio-screw-${screwPos[i]}`;
      hex.setAttribute('aria-hidden', 'true');
      chassis.appendChild(hex);
    }

    // Top Hardware Bezel (Inset Matte Badge, Rotary Knobs, Chrome Toggles, Summary, Close)
    const bezel = document.createElement('div');
    bezel.className = 'tf-folio-bezel';

    const nameplate = document.createElement('div');
    nameplate.className = 'tf-folio-nameplate';
    const bezelTitle = document.createElement('h2');
    bezelTitle.className = 'tf-folio-title';
    bezelTitle.textContent = 'TENFOLD — THE FIGURA FOLIO & BLOCK-FUSION WORKBENCH';
    const bezelSub = document.createElement('span');
    bezelSub.className = 'tf-folio-subtitle';
    bezelSub.textContent = 'MODEL TF-01 // ARCHIVAL HARDWARE INTERFACE';
    nameplate.append(bezelTitle, bezelSub);

    const knobsGroup = document.createElement('div');
    knobsGroup.className = 'tf-folio-hardware-deco';
    knobsGroup.setAttribute('aria-hidden', 'true');

    const ledDark = document.createElement('span');
    ledDark.className = 'tf-bezel-led is-dark';
    const ledAmber1 = document.createElement('span');
    ledAmber1.className = 'tf-bezel-led is-amber';

    const knobOrange = document.createElement('span');
    knobOrange.className = 'tf-rotary-knob tf-knob-orange';
    const knobYellow = document.createElement('span');
    knobYellow.className = 'tf-rotary-knob tf-knob-yellow';

    const ledAmber2 = document.createElement('span');
    ledAmber2.className = 'tf-bezel-led is-amber';

    const switch1 = document.createElement('span');
    switch1.className = 'tf-chrome-toggle is-up';
    const switch2 = document.createElement('span');
    switch2.className = 'tf-chrome-toggle';

    knobsGroup.append(
      ledDark,
      ledAmber1,
      knobOrange,
      knobYellow,
      ledAmber2,
      switch1,
      switch2
    );

    const bezelRight = document.createElement('div');
    bezelRight.className = 'tf-folio-bezel-right';

    this.summaryCountEl = document.createElement('span');
    this.summaryCountEl.className = 'tf-folio-summary-pill';
    this.summaryCountEl.textContent = `CAPTURED 01 / ${TOTAL_LOCKED_ROSTER}`;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tf-keycap tf-folio-close';
    closeBtn.textContent = '[ESC / TAB] CLOSE';
    closeBtn.addEventListener('click', () => this.callbacks.onClose());

    bezelRight.append(this.summaryCountEl, closeBtn);
    bezel.append(nameplate, knobsGroup, bezelRight);

    // Open 3-Ring Archival Binder Spread
    const binderBody = document.createElement('div');
    binderBody.className = 'tf-binder-frame';

    // 5 Vertical Color-Coded Family Tabs
    const tabRail = document.createElement('nav');
    tabRail.className = 'tf-family-tabs';
    tabRail.setAttribute('aria-label', 'Figura Toy Families');

    for (let i = 0; i < FAMILIES.length; i += 1) {
      const fam = FAMILIES[i];
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `tf-family-tab tf-fam-${fam.toLowerCase()}`;
      tab.textContent = fam;
      tab.addEventListener('click', () => this.selectFamily(fam));
      tabRail.appendChild(tab);
      this.familyTabBtns.set(fam, tab);
    }

    const spread = document.createElement('div');
    spread.className = 'tf-binder-spread';

    // --- LEFT ARCHIVAL DOT-GRID PAGE (Blueprint Folio) ---
    const leftPage = document.createElement('div');
    leftPage.className = 'tf-binder-page tf-binder-left';

    const famHeader = document.createElement('div');
    famHeader.className = 'tf-family-header';
    this.familyHeadingEl = document.createElement('span');
    this.familyHeadingEl.className = 'tf-family-heading';
    this.familyHeadingEl.textContent = 'METROLOG FAMILY';
    this.familyRangeEl = document.createElement('span');
    this.familyRangeEl.className = 'tf-family-range';
    this.familyRangeEl.textContent = 'FG-091..120';
    famHeader.append(this.familyHeadingEl, this.familyRangeEl);

    // Family Roster Strip (pre-allocated slots)
    const rosterStrip = document.createElement('div');
    rosterStrip.className = 'tf-roster-strip';
    for (let i = 0; i < MAX_ROSTER_SLOTS; i += 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tf-roster-chip';
      btn.hidden = true;
      btn.dataset.blueprintId = '';

      const numEl = document.createElement('span');
      numEl.className = 'tf-roster-num';
      const nameEl = document.createElement('span');
      nameEl.className = 'tf-roster-name';
      const badgeEl = document.createElement('span');
      badgeEl.className = 'tf-roster-badge';

      btn.append(numEl, nameEl, badgeEl);
      btn.addEventListener('click', () => {
        const bpId = btn.dataset.blueprintId;
        if (bpId) {
          this.selectedBlueprintId = bpId;
          if (this.latestSave) {
            this.renderCurrentState(this.latestSave);
          }
        }
      });

      rosterStrip.appendChild(btn);
      this.rosterSlots.push({ btn, numEl, nameEl, badgeEl });
    }

    // Selected Figura Blueprint Card (embedded directly onto archival page)
    this.cardEl = document.createElement('div');
    this.cardEl.className = 'tf-blueprint-card';

    const cardHeader = document.createElement('div');
    cardHeader.className = 'tf-bp-header';

    const cardTitles = document.createElement('div');
    cardTitles.className = 'tf-bp-titles';
    this.cardTitleEl = document.createElement('h3');
    this.cardTitleEl.className = 'tf-bp-title';
    this.cardTitleEl.textContent = 'FIGURA FOLIO #091 — TAPELASH';
    this.cardGenusEl = document.createElement('span');
    this.cardGenusEl.className = 'tf-bp-genus';
    this.cardGenusEl.textContent = 'CLASS: METROLOG // GENUS: TAPE-MEASURE CHAMELEON';
    cardTitles.append(this.cardTitleEl, this.cardGenusEl);

    this.cardCaptureModeEl = document.createElement('span');
    this.cardCaptureModeEl.className = 'tf-bp-capture-tag';
    this.cardCaptureModeEl.textContent = 'EXACT-ZERO';

    cardHeader.append(cardTitles, this.cardCaptureModeEl);

    // Wide Archival Blueprint Portrait Card
    this.previewStageEl = document.createElement('div');
    this.previewStageEl.className = 'tf-bp-preview';

    this.previewImgEl = document.createElement('img');
    this.previewImgEl.className = 'tf-bp-img';
    this.previewImgEl.alt = 'Figura Blueprint Portrait';
    this.previewImgEl.addEventListener('load', () => {
      this.previewStageEl.classList.remove('is-img-missing');
    });
    this.previewImgEl.addEventListener('error', () => {
      if (this.previewFallbackStage === 0 && this.currentAssetId) {
        this.previewFallbackStage = 1;
        this.previewImgEl.src = `./assets/figuras/${this.currentAssetId}.webp`;
      } else {
        this.previewFallbackStage = 2;
        this.previewStageEl.classList.add('is-img-missing');
      }
    });

    this.previewFallbackEl = document.createElement('span');
    this.previewFallbackEl.className = 'tf-bp-fallback';
    this.previewFallbackEl.textContent = 'CUTOUT BLUEPRINT';

    this.previewStageEl.append(this.previewImgEl, this.previewFallbackEl);

    // 3 Crisp Horizontal Dark-Ink 10-Square Stat Bars
    const statsCol = document.createElement('div');
    statsCol.className = 'tf-bp-stats';

    this.capacityBar = this.createStatBar('TEN-FRAME CAPACITY:');
    this.tensionBar = this.createStatBar('TENSION FORCE:');
    this.accuracyBar = this.createStatBar('ACCURACY RATING:');

    statsCol.append(
      this.capacityBar.rowEl,
      this.tensionBar.rowEl,
      this.accuracyBar.rowEl
    );

    const metaRow = document.createElement('div');
    metaRow.className = 'tf-bp-meta-row';

    this.skillTagEl = document.createElement('span');
    this.skillTagEl.className = 'tf-bp-skill-tag';
    this.skillTagEl.textContent = 'SKILL · GAP COUNTING';

    this.descEl = document.createElement('p');
    this.descEl.className = 'tf-bp-desc';
    this.descEl.textContent = '';

    metaRow.append(this.skillTagEl, this.descEl);

    // Holographic Exact-Zero Verified Pill + Set as Lead Keycap
    const cardFooter = document.createElement('div');
    cardFooter.className = 'tf-bp-footer';

    this.holoStampEl = document.createElement('div');
    this.holoStampEl.className = 'tf-holo-stamp';
    this.holoStampEl.textContent = 'EXACT-ZERO // VERIFIED // 00.00% REMAINDER';

    this.setLeadBtn = document.createElement('button');
    this.setLeadBtn.type = 'button';
    this.setLeadBtn.className = 'tf-keycap tf-set-lead-btn';
    this.setLeadBtn.textContent = '[SET AS LEAD]';
    this.setLeadBtn.addEventListener('click', () => {
      this.callbacks.onSetLead(this.selectedBlueprintId);
    });

    cardFooter.append(this.holoStampEl, this.setLeadBtn);

    this.cardEl.append(cardHeader, this.previewStageEl, statsCol, metaRow, cardFooter);
    leftPage.append(famHeader, rosterStrip, this.cardEl);

    // --- CENTER METALLIC 3-RING CHROME SPINE ---
    const spine = document.createElement('div');
    spine.className = 'tf-binder-spine';
    spine.setAttribute('aria-hidden', 'true');

    const spineCapTop = document.createElement('span');
    spineCapTop.className = 'tf-spine-cap tf-spine-cap-top';
    const spineCapBottom = document.createElement('span');
    spineCapBottom.className = 'tf-spine-cap tf-spine-cap-bottom';
    spine.append(spineCapTop, spineCapBottom);

    for (let r = 0; r < 3; r += 1) {
      const ringWrap = document.createElement('div');
      ringWrap.className = 'tf-binder-ring-unit';
      const holeL = document.createElement('span');
      holeL.className = 'tf-ring-hole tf-ring-hole-l';
      const holeR = document.createElement('span');
      holeR.className = 'tf-ring-hole tf-ring-hole-r';
      const ring = document.createElement('div');
      ring.className = 'tf-binder-ring';
      ringWrap.append(holeL, holeR, ring);
      spine.appendChild(ringWrap);
    }

    // --- RIGHT ARCHIVAL DOT-GRID PAGE (Block-Fusion Workbench) ---
    const rightPage = document.createElement('div');
    rightPage.className = 'tf-binder-page tf-binder-right';

    this.workbench = new BlockFusionWorkbench(rightPage, {
      onFuseUnitMites: () => this.callbacks.onFuseUnitMites(),
      onExportSave: () => this.callbacks.onExportSave(),
      onImportSave: (jsonText) => this.callbacks.onImportSave(jsonText),
      onToggleCozy: () => this.callbacks.onToggleCozy(),
      onGradeChange: (gradeLevel) => this.callbacks.onGradeChange?.(gradeLevel),
      onFlipCard: () => this.cycleCard(1),
    });

    spread.append(leftPage, spine, rightPage);
    binderBody.append(tabRail, spread);
    chassis.append(bezel, binderBody);
    this.container.appendChild(chassis);
  }

  public open(save: TenfoldSaveData, focusBlueprintId?: string): void {
    this.latestSave = save;
    const targetId = focusBlueprintId ?? save.squad[0]?.blueprintId ?? 'tapelash';
    const bp = FIGURA_BY_ID[targetId];
    if (bp) {
      this.activeFamily = bp.family;
      this.selectedBlueprintId = bp.id;
    }
    this.container.hidden = false;
    this.renderCurrentState(save);
  }

  public close(): void {
    this.container.hidden = true;
  }

  public isOpen(): boolean {
    return !this.container.hidden;
  }

  public update(save: TenfoldSaveData): void {
    this.latestSave = save;
    if (!this.container.hidden) {
      this.renderCurrentState(save);
    }
  }

  public selectFamily(family: FiguraFamily): void {
    this.activeFamily = family;
    const list = this.blueprintsByFamily[family];
    if (list.length > 0 && !list.some((b) => b.id === this.selectedBlueprintId)) {
      this.selectedBlueprintId = list[0].id;
    }
    if (this.latestSave) {
      this.renderCurrentState(this.latestSave);
    }
  }

  public cycleCard(delta: -1 | 1): void {
    const idx = FIGURA_BLUEPRINTS.findIndex((b) => b.id === this.selectedBlueprintId);
    const len = FIGURA_BLUEPRINTS.length;
    const nextIdx = ((idx < 0 ? 0 : idx) + delta + len) % len;
    const nextBp = FIGURA_BLUEPRINTS[nextIdx];
    this.activeFamily = nextBp.family;
    this.selectedBlueprintId = nextBp.id;
    if (this.latestSave) {
      this.renderCurrentState(this.latestSave);
    }
  }

  public triggerFuseShortcut(): void {
    this.workbench.triggerFuseShortcut();
  }

  public setSelectedAsLeadIfPossible(): void {
    if (!this.latestSave) return;
    const entry = this.latestSave.folio[this.selectedBlueprintId];
    const isAlreadyLead = this.latestSave.squad[0]?.blueprintId === this.selectedBlueprintId;
    if (entry?.captured && !isAlreadyLead) {
      this.callbacks.onSetLead(this.selectedBlueprintId);
    }
  }

  private createStatBar(label: string): StatBarNodes {
    const rowEl = document.createElement('div');
    rowEl.className = 'tf-stat-bar';

    const labelEl = document.createElement('span');
    labelEl.className = 'tf-stat-label';
    labelEl.textContent = label;

    const pipRow = document.createElement('div');
    pipRow.className = 'tf-stat-pips';
    const pips: HTMLSpanElement[] = [];
    for (let i = 0; i < 10; i += 1) {
      const pip = document.createElement('span');
      pip.className = 'tf-pip-stat';
      pipRow.appendChild(pip);
      pips.push(pip);
    }

    const valueEl = document.createElement('span');
    valueEl.className = 'tf-stat-val';
    valueEl.textContent = '0 / 10';

    rowEl.append(labelEl, pipRow, valueEl);
    return { rowEl, valueEl, pips };
  }

  private renderCurrentState(save: TenfoldSaveData): void {
    // Summary count
    let capturedCount = 0;
    for (const id in save.folio) {
      if (save.folio[id]?.captured) {
        capturedCount += 1;
      }
    }
    this.summaryCountEl.textContent = `CAPTURED ${pad2(capturedCount)} / ${TOTAL_LOCKED_ROSTER}`;

    // Family tabs active state
    for (let i = 0; i < FAMILIES.length; i += 1) {
      const fam = FAMILIES[i];
      const btn = this.familyTabBtns.get(fam);
      if (btn) {
        const isActive = fam === this.activeFamily;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-current', isActive ? 'page' : 'false');
      }
    }

    this.familyHeadingEl.textContent = `${this.activeFamily} INDEX`;
    this.familyRangeEl.textContent = FAMILY_RANGES[this.activeFamily];

    // Family roster chips
    const familyList = this.blueprintsByFamily[this.activeFamily];
    const leadId = save.squad[0]?.blueprintId ?? '';

    for (let i = 0; i < MAX_ROSTER_SLOTS; i += 1) {
      const slot = this.rosterSlots[i];
      if (i < familyList.length) {
        const bp = familyList[i];
        const entry = save.folio[bp.id];
        const isCaptured = Boolean(entry?.captured);
        const isFoil = Boolean(entry?.foil);
        const isLead = bp.id === leadId;

        slot.btn.hidden = false;
        slot.btn.dataset.blueprintId = bp.id;
        slot.btn.classList.toggle('is-selected', bp.id === this.selectedBlueprintId);
        slot.btn.classList.toggle('is-captured', isCaptured);
        slot.btn.classList.toggle('is-foil', isFoil);
        slot.btn.classList.toggle('is-locked', !isCaptured);

        slot.numEl.textContent = `#${pad3(bp.folioNumber)}`;
        slot.nameEl.textContent = bp.name.toUpperCase();
        slot.badgeEl.textContent = isLead
          ? 'LEAD'
          : isFoil
            ? 'FOIL'
            : isCaptured
              ? 'OK'
              : 'LOCK';
      } else {
        slot.btn.hidden = true;
        slot.btn.dataset.blueprintId = '';
      }
    }

    // Selected Blueprint Card
    const bp = FIGURA_BY_ID[this.selectedBlueprintId] ?? familyList[0] ?? FIGURA_BLUEPRINTS[0];
    const entry = save.folio[bp.id];
    const captured = Boolean(entry?.captured);
    const foil = Boolean(entry?.foil);
    const isLead = bp.id === leadId;

    this.cardEl.classList.toggle('is-locked', !captured);
    this.cardEl.classList.toggle('is-foil', foil);

    this.cardTitleEl.textContent = `FIGURA FOLIO #${pad3(bp.folioNumber)} — ${bp.name.toUpperCase()}`;
    this.cardGenusEl.textContent = `CLASS: ${bp.family} // GENUS: ${bp.genus.toUpperCase()}`;
    this.cardCaptureModeEl.textContent =
      bp.captureMode === 'exact_ten' ? 'EXACT-10' : 'EXACT-ZERO';

    if (this.currentAssetId !== bp.assetId) {
      this.currentAssetId = bp.assetId;
      this.previewFallbackStage = 0;
      this.previewStageEl.classList.remove('is-img-missing');
      this.previewImgEl.src = `./assets/portraits/${bp.assetId}.webp`;
    }
    this.previewImgEl.alt = `${bp.name} blueprint portrait`;
    this.previewStageEl.classList.toggle('is-locked', !captured);
    this.previewFallbackEl.textContent = captured
      ? bp.name.toUpperCase()
      : 'UNDISCOVERED';

    // 3 Crisp Dark-Ink 10-Square Stat Bars
    const capacityPips = Math.max(1, Math.min(10, Math.round((bp.baseHp / 24) * 10)));
    this.updateStatBar(this.capacityBar, capacityPips, `${capacityPips} / 10`);
    this.updateStatBar(this.tensionBar, bp.tensionForce, `${bp.tensionForce} / 10`);
    this.updateStatBar(this.accuracyBar, bp.accuracyRating, `${bp.accuracyRating} / 10`);

    this.skillTagEl.textContent = `HP ${pad2(bp.baseHp)} · ${SKILL_LABELS[bp.mathSkill]}`;
    this.descEl.textContent = captured
      ? bp.description
      : `Unregistered blueprint in ${bp.family} index. Capture with Exact precision to unlock field notes.`;

    // Iridescent Holographic Exact-Zero Verified Pill
    this.holoStampEl.hidden = !captured;
    this.holoStampEl.classList.toggle('is-foil', foil);
    this.holoStampEl.textContent = foil
      ? 'FOIL EXACT-ZERO // VERIFIED // 00.00% REMAINDER'
      : 'EXACT-ZERO // VERIFIED // 00.00% REMAINDER';

    // Set as Lead Button
    if (!captured) {
      this.setLeadBtn.textContent = 'LOCKED';
      this.setLeadBtn.disabled = true;
      this.setLeadBtn.classList.remove('is-lead');
    } else if (isLead) {
      this.setLeadBtn.textContent = 'ACTIVE SQUAD LEAD';
      this.setLeadBtn.disabled = true;
      this.setLeadBtn.classList.add('is-lead');
    } else {
      this.setLeadBtn.textContent = '[SET AS LEAD]';
      this.setLeadBtn.disabled = false;
      this.setLeadBtn.classList.remove('is-lead');
    }

    // Right Page: Block-Fusion Workbench
    this.workbench.update(save);
  }

  private updateStatBar(
    bar: StatBarNodes,
    filledCount: number,
    valueText: string
  ): void {
    const safeFill = Math.max(0, Math.min(10, Math.round(filledCount)));
    bar.valueEl.textContent = valueText;
    for (let i = 0; i < 10; i += 1) {
      const pip = bar.pips[i];
      pip.classList.toggle('is-filled', i < safeFill);
    }
  }
}
