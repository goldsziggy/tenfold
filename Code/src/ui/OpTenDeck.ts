/**
 * TENFOLD — OP-TEN Hardware Synthesizer Deck & Top Telemetry HUD
 * Pre-allocates all DOM nodes once in constructor.
 * Zero HTML string rebuilds and zero per-frame DOM allocations.
 */

import type {
  BattleState,
  RailOp,
  TenfoldSaveData,
} from '../contracts/tenfold.types.ts';
import { TOTAL_LOCKED_ROSTER } from '../data/zone1.manifest.ts';
import { SplitFlapDisplay } from './SplitFlapDisplay.ts';

export interface OpTenCallbacks {
  onBlockClick: (blockId: string) => void;
  onOpClick: (op: RailOp) => void;
  onSplitClick: () => void;
  onSplitDigit: (digit: number) => void;
  onFuseTenClick: () => void;
  onUndoClick: () => void;
  onClearClick: () => void;
  onFireClick: () => void;
  onTapePatchClick: () => void;
  onToggleCozy: () => void;
  onToggleMute: () => void;
  onOpenFolio: () => void;
  onRetreat: () => void;
}

export interface OpTenDeckOptions {
  topContainer: HTMLElement;
  bottomContainer: HTMLElement;
  callbacks: OpTenCallbacks;
}

interface BlockSlotNodes {
  button: HTMLButtonElement;
  numEl: HTMLSpanElement;
  tagEl: HTMLSpanElement;
}

const MAX_HP_PIPS = 40;
const MAX_STABILITY_PIPS = 30;
const MAX_ARMOR_PIPS = 10;
const MAX_RAIL_SLOTS = 8;

function pad2(n: number): string {
  const clamped = Math.max(0, Math.floor(n));
  return clamped < 10 ? `0${clamped}` : String(clamped);
}

function pad3(n: number): string {
  const clamped = Math.max(0, Math.floor(n));
  if (clamped < 10) return `00${clamped}`;
  if (clamped < 100) return `0${clamped}`;
  return String(clamped);
}

export class OpTenDeck {
  private readonly topContainer: HTMLElement;
  private readonly bottomContainer: HTMLElement;
  private readonly callbacks: OpTenCallbacks;

  // Reusable lookup set to avoid per-update allocations
  private readonly railBlockIds = new Set<string>();

  // Top Left Pod (Player Telemetry)
  private readonly activeFiguraLabelEl: HTMLSpanElement;
  private readonly abacusLedEl: HTMLDivElement;
  private readonly abacusTextEl: HTMLSpanElement;
  private readonly patchBtn: HTMLButtonElement;
  private readonly hpFlap: SplitFlapDisplay;
  private readonly hpNumericEl: HTMLSpanElement;
  private readonly playerHpRows: HTMLDivElement[] = [];
  private readonly playerHpPips: HTMLSpanElement[] = [];

  // Top Center Strip (Mode, Cozy, Mute, Folio, Retreat)
  private readonly modePillEl: HTMLSpanElement;
  private readonly cozyToggleBtn: HTMLButtonElement;
  private readonly cozyStateEl: HTMLSpanElement;
  private readonly muteToggleBtn: HTMLButtonElement;
  private readonly muteStateEl: HTMLSpanElement;
  private readonly folioBtn: HTMLButtonElement;
  private readonly retreatBtn: HTMLButtonElement;

  // Top Right Pod (Target Telemetry & Stamps/Folio)
  private readonly targetFlap: SplitFlapDisplay;
  private readonly targetSubLabelEl: HTMLSpanElement;
  private readonly targetPipWrapEl: HTMLDivElement;
  private readonly stabilityRows: HTMLDivElement[] = [];
  private readonly stabilityPips: HTMLSpanElement[] = [];
  private readonly armorRowEl: HTMLDivElement;
  private readonly armorPips: HTMLSpanElement[] = [];
  private readonly overworldSummaryEl: HTMLDivElement;
  private readonly stampsFolioEl: HTMLSpanElement;

  // Bottom Deck (OP-TEN Synthesizer)
  private readonly handHintEl: HTMLSpanElement;
  private readonly blockSlots: BlockSlotNodes[] = [];
  private readonly opAddBtn: HTMLButtonElement;
  private readonly opSubBtn: HTMLButtonElement;
  private readonly splitBtn: HTMLButtonElement;
  private readonly fuseBtn: HTMLButtonElement;
  private readonly opArrayBtn: HTMLButtonElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly splitBarEl: HTMLDivElement;
  private readonly splitBarPromptEl: HTMLSpanElement;
  private readonly splitDigitBtns: HTMLButtonElement[] = [];

  // Equation Split-Flap & LEDs
  private readonly equationFlap: SplitFlapDisplay;
  private readonly ledBullseyeEl: HTMLSpanElement;
  private readonly ledTenForgeEl: HTMLSpanElement;
  private readonly ledExactEl: HTMLSpanElement;
  private readonly ledExactLabelEl: HTMLSpanElement;
  private readonly evalNoteEl: HTMLSpanElement;

  // Far-Right Fire & Clear
  private readonly fireBtn: HTMLButtonElement;
  private readonly clearBtn: HTMLButtonElement;

  private muted = false;

  constructor(options: OpTenDeckOptions) {
    this.topContainer = options.topContainer;
    this.bottomContainer = options.bottomContainer;
    this.callbacks = options.callbacks;

    this.topContainer.textContent = '';
    this.bottomContainer.textContent = '';

    // =========================================================
    // 1. TOP TELEMETRY LAYER (#hud-top)
    // =========================================================

    // --- Left Putty-White Hardware Pod (Player) ---
    const leftPod = document.createElement('div');
    leftPod.className = 'tf-pod tf-pod-player';

    const leftTopRow = document.createElement('div');
    leftTopRow.className = 'tf-pod-header';

    this.activeFiguraLabelEl = document.createElement('span');
    this.activeFiguraLabelEl.className = 'tf-pod-title';
    this.activeFiguraLabelEl.textContent = 'UNIT 01 · TAPELASH';

    this.abacusLedEl = document.createElement('div');
    this.abacusLedEl.className = 'tf-abacus-led';
    const abacusDot = document.createElement('span');
    abacusDot.className = 'tf-led-dot tf-led-mustard';
    this.abacusTextEl = document.createElement('span');
    this.abacusTextEl.className = 'tf-abacus-val';
    this.abacusTextEl.textContent = '×1';
    this.abacusLedEl.append(abacusDot, this.abacusTextEl);

    this.patchBtn = document.createElement('button');
    this.patchBtn.type = 'button';
    this.patchBtn.className = 'tf-micro-key tf-patch-key';
    this.patchBtn.textContent = '[H] PATCH ×0';
    this.patchBtn.addEventListener('click', () => this.callbacks.onTapePatchClick());

    leftTopRow.append(this.activeFiguraLabelEl, this.abacusLedEl, this.patchBtn);

    const leftMidRow = document.createElement('div');
    leftMidRow.className = 'tf-hp-row-wrap';

    this.hpFlap = new SplitFlapDisplay(5, {
      className: 'tf-flap-sm',
      initialText: 'HP 15',
      ariaLabel: 'Player Hit Points',
    });

    this.hpNumericEl = document.createElement('span');
    this.hpNumericEl.className = 'tf-hp-fraction';
    this.hpNumericEl.textContent = '15/15';

    const hpGrid = document.createElement('div');
    hpGrid.className = 'tf-pip-grid tf-hp-grid';
    for (let r = 0; r < MAX_HP_PIPS / 10; r += 1) {
      const row = document.createElement('div');
      row.className = 'tf-pip-row';
      for (let c = 0; c < 10; c += 1) {
        const pip = document.createElement('span');
        pip.className = 'tf-pip tf-pip-hp';
        row.appendChild(pip);
        this.playerHpPips.push(pip);
      }
      hpGrid.appendChild(row);
      this.playerHpRows.push(row);
    }

    const hpReadoutCol = document.createElement('div');
    hpReadoutCol.className = 'tf-hp-readout-col';
    hpReadoutCol.append(this.hpFlap.element, this.hpNumericEl);

    leftMidRow.append(hpReadoutCol, hpGrid);
    leftPod.append(leftTopRow, leftMidRow);

    // --- Center Controls Strip ---
    const centerPod = document.createElement('div');
    centerPod.className = 'tf-pod tf-pod-center';

    this.modePillEl = document.createElement('span');
    this.modePillEl.className = 'tf-mode-pill';
    this.modePillEl.textContent = 'OVERWORLD · UNITVILLE PLAZA';

    const controlRow = document.createElement('div');
    controlRow.className = 'tf-center-controls';

    this.cozyToggleBtn = document.createElement('button');
    this.cozyToggleBtn.type = 'button';
    this.cozyToggleBtn.className = 'tf-hw-switch';
    this.cozyToggleBtn.setAttribute('aria-pressed', 'false');
    const cozyTrack = document.createElement('span');
    cozyTrack.className = 'tf-switch-track';
    const cozyKnob = document.createElement('span');
    cozyKnob.className = 'tf-switch-thumb';
    cozyTrack.appendChild(cozyKnob);
    this.cozyStateEl = document.createElement('span');
    this.cozyStateEl.className = 'tf-switch-label';
    this.cozyStateEl.textContent = 'COZY OFF';
    this.cozyToggleBtn.append(cozyTrack, this.cozyStateEl);
    this.cozyToggleBtn.addEventListener('click', () => this.callbacks.onToggleCozy());

    this.muteToggleBtn = document.createElement('button');
    this.muteToggleBtn.type = 'button';
    this.muteToggleBtn.className = 'tf-micro-key tf-mute-key';
    this.muteToggleBtn.setAttribute('aria-pressed', 'false');
    const muteDot = document.createElement('span');
    muteDot.className = 'tf-led-dot tf-led-audio';
    this.muteStateEl = document.createElement('span');
    this.muteStateEl.textContent = 'SFX ON';
    this.muteToggleBtn.append(muteDot, this.muteStateEl);
    this.muteToggleBtn.addEventListener('click', () => {
      this.setMuted(!this.muted);
      this.callbacks.onToggleMute();
    });

    this.folioBtn = document.createElement('button');
    this.folioBtn.type = 'button';
    this.folioBtn.className = 'tf-micro-key tf-folio-key';
    this.folioBtn.textContent = '[TAB] FOLIO';
    this.folioBtn.addEventListener('click', () => this.callbacks.onOpenFolio());

    this.retreatBtn = document.createElement('button');
    this.retreatBtn.type = 'button';
    this.retreatBtn.className = 'tf-micro-key tf-retreat-key';
    this.retreatBtn.textContent = '[ESC] RETREAT';
    this.retreatBtn.hidden = true;
    this.retreatBtn.addEventListener('click', () => this.callbacks.onRetreat());

    controlRow.append(this.cozyToggleBtn, this.muteToggleBtn, this.folioBtn, this.retreatBtn);
    centerPod.append(this.modePillEl, controlRow);

    // --- Right Putty-White Hardware Pod (Target & Stamps) ---
    const rightPod = document.createElement('div');
    rightPod.className = 'tf-pod tf-pod-target';

    const rightTopRow = document.createElement('div');
    rightTopRow.className = 'tf-pod-header tf-pod-header-right';

    this.targetFlap = new SplitFlapDisplay(16, {
      className: 'tf-flap-sm tf-flap-target',
      initialText: 'TARGET: EXACT 0 ',
      ariaLabel: 'Capture Target',
    });

    this.targetSubLabelEl = document.createElement('span');
    this.targetSubLabelEl.className = 'tf-target-sub';
    this.targetSubLabelEl.textContent = 'ZONE 01 · READY';

    rightTopRow.append(this.targetFlap.element, this.targetSubLabelEl);

    this.targetPipWrapEl = document.createElement('div');
    this.targetPipWrapEl.className = 'tf-target-pips-wrap';

    const stabGrid = document.createElement('div');
    stabGrid.className = 'tf-pip-grid tf-stab-grid';
    for (let r = 0; r < MAX_STABILITY_PIPS / 10; r += 1) {
      const row = document.createElement('div');
      row.className = 'tf-pip-row';
      for (let c = 0; c < 10; c += 1) {
        const pip = document.createElement('span');
        pip.className = 'tf-pip tf-pip-stab';
        row.appendChild(pip);
        this.stabilityPips.push(pip);
      }
      stabGrid.appendChild(row);
      this.stabilityRows.push(row);
    }

    this.armorRowEl = document.createElement('div');
    this.armorRowEl.className = 'tf-pip-row tf-armor-row';
    const armorTag = document.createElement('span');
    armorTag.className = 'tf-armor-tag';
    armorTag.textContent = 'ARM';
    this.armorRowEl.appendChild(armorTag);
    for (let c = 0; c < MAX_ARMOR_PIPS; c += 1) {
      const pip = document.createElement('span');
      pip.className = 'tf-pip tf-pip-armor';
      this.armorRowEl.appendChild(pip);
      this.armorPips.push(pip);
    }

    this.targetPipWrapEl.append(stabGrid, this.armorRowEl);

    this.overworldSummaryEl = document.createElement('div');
    this.overworldSummaryEl.className = 'tf-overworld-summary';
    this.overworldSummaryEl.textContent = 'MITES 00/10 · EXACT-0 STREAK 00';
    this.overworldSummaryEl.hidden = true;

    this.stampsFolioEl = document.createElement('span');
    this.stampsFolioEl.className = 'tf-stamps-folio';
    this.stampsFolioEl.textContent = `000 STAMPS · FOLIO 00/${TOTAL_LOCKED_ROSTER}`;

    rightPod.append(
      rightTopRow,
      this.targetPipWrapEl,
      this.overworldSummaryEl,
      this.stampsFolioEl
    );

    this.topContainer.append(leftPod, centerPod, rightPod);

    // =========================================================
    // 2. BOTTOM OP-TEN SYNTHESIZER DECK (#hud-bottom)
    // =========================================================
    const chassis = document.createElement('div');
    chassis.className = 'tf-opten-chassis';

    // Silkscreen top bar
    const deckHeader = document.createElement('div');
    deckHeader.className = 'tf-opten-header';

    const brandLabel = document.createElement('span');
    brandLabel.className = 'tf-opten-brand';
    brandLabel.textContent = 'OP-TEN // FOLD ENGINE V.02';

    const screws = document.createElement('span');
    screws.className = 'tf-opten-specs';
    screws.textContent = '1U = 24PX · MAGNETIC BASE-10 RAIL';

    this.handHintEl = document.createElement('span');
    this.handHintEl.className = 'tf-opten-hint';
    this.handHintEl.textContent = 'KEYS: [1-9] BLOCK · [+/-] OP · [S] SPLIT · [F] FUSE · [ENTER] FIRE';

    deckHeader.append(brandLabel, screws, this.handHintEl);

    // Main 4-zone instrument body
    const deckBody = document.createElement('div');
    deckBody.className = 'tf-opten-body';

    // --- Zone 1: Recessed #2B2E34 Magnetic Rail (8 pre-allocated Snap-Blocks) ---
    const railZone = document.createElement('div');
    railZone.className = 'tf-rail-zone';

    const railGroove = document.createElement('div');
    railGroove.className = 'tf-magnetic-rail';
    railGroove.setAttribute('role', 'group');
    railGroove.setAttribute('aria-label', 'Snap-Block Magnetic Rail');

    for (let i = 0; i < MAX_RAIL_SLOTS; i += 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tf-snap-block';
      btn.hidden = true;
      btn.dataset.blockId = '';

      const numEl = document.createElement('span');
      numEl.className = 'tf-block-num';
      numEl.textContent = '[1]';

      const tagEl = document.createElement('span');
      tagEl.className = 'tf-block-tag';
      tagEl.textContent = '';

      btn.append(numEl, tagEl);
      btn.addEventListener('click', () => {
        const id = btn.dataset.blockId;
        if (id) {
          this.callbacks.onBlockClick(id);
        }
      });

      railGroove.appendChild(btn);
      this.blockSlots.push({ button: btn, numEl, tagEl });
    }

    railZone.appendChild(railGroove);

    // --- Zone 2: Center-Left PBT Mechanical Keycaps + Pre-allocated Split Bar ---
    const keysZone = document.createElement('div');
    keysZone.className = 'tf-keys-zone';

    const keyGrid = document.createElement('div');
    keyGrid.className = 'tf-keycap-grid';

    this.opAddBtn = this.createKeycap('+ SNAP', 'tf-keycap tf-key-op', () =>
      this.callbacks.onOpClick('+')
    );
    this.opSubBtn = this.createKeycap('- SLICE', 'tf-keycap tf-key-op', () =>
      this.callbacks.onOpClick('-')
    );
    this.splitBtn = this.createKeycap('S SPLIT', 'tf-keycap tf-key-tool', () =>
      this.callbacks.onSplitClick()
    );
    this.fuseBtn = this.createKeycap('F FUSE-10', 'tf-keycap tf-key-fuse', () =>
      this.callbacks.onFuseTenClick()
    );
    this.opArrayBtn = this.createKeycap('× ARRAY', 'tf-keycap tf-key-array', () =>
      this.callbacks.onOpClick('x')
    );
    this.undoBtn = this.createKeycap('⌫ UNDO', 'tf-keycap tf-key-undo', () =>
      this.callbacks.onUndoClick()
    );

    keyGrid.append(
      this.opAddBtn,
      this.opSubBtn,
      this.splitBtn,
      this.fuseBtn,
      this.opArrayBtn,
      this.undoBtn
    );

    // Pre-allocated Split-Choice Bar (1..9)
    this.splitBarEl = document.createElement('div');
    this.splitBarEl.className = 'tf-split-bar';
    this.splitBarEl.hidden = true;

    this.splitBarPromptEl = document.createElement('span');
    this.splitBarPromptEl.className = 'tf-split-prompt';
    this.splitBarPromptEl.textContent = 'SPLIT INTO:';
    this.splitBarEl.appendChild(this.splitBarPromptEl);

    const splitDigitsWrap = document.createElement('div');
    splitDigitsWrap.className = 'tf-split-digits';
    for (let d = 1; d <= 9; d += 1) {
      const digitBtn = document.createElement('button');
      digitBtn.type = 'button';
      digitBtn.className = 'tf-split-digit-key';
      digitBtn.textContent = String(d);
      const digitVal = d;
      digitBtn.addEventListener('click', () => this.callbacks.onSplitDigit(digitVal));
      splitDigitsWrap.appendChild(digitBtn);
      this.splitDigitBtns.push(digitBtn);
    }
    this.splitBarEl.appendChild(splitDigitsWrap);

    keysZone.append(keyGrid, this.splitBarEl);

    // --- Zone 3: Center-Right Split-Flap Equation Readout & Status LEDs ---
    const readoutZone = document.createElement('div');
    readoutZone.className = 'tf-readout-zone';

    this.equationFlap = new SplitFlapDisplay(28, {
      className: 'tf-flap-eq',
      initialText: 'PLACE BLOCKS ON MAGNETIC RAIL',
      ariaLabel: 'Equation Readout',
    });

    const ledStrip = document.createElement('div');
    ledStrip.className = 'tf-led-strip';

    const bullseyeChip = document.createElement('span');
    bullseyeChip.className = 'tf-led-chip';
    this.ledBullseyeEl = document.createElement('span');
    this.ledBullseyeEl.className = 'tf-led-dot tf-led-cobalt';
    const bullseyeText = document.createElement('span');
    bullseyeText.textContent = 'BULLSEYE';
    bullseyeChip.append(this.ledBullseyeEl, bullseyeText);

    const tenForgeChip = document.createElement('span');
    tenForgeChip.className = 'tf-led-chip';
    this.ledTenForgeEl = document.createElement('span');
    this.ledTenForgeEl.className = 'tf-led-dot tf-led-mustard';
    const tenForgeText = document.createElement('span');
    tenForgeText.textContent = 'TEN-FORGE';
    tenForgeChip.append(this.ledTenForgeEl, tenForgeText);

    const exactChip = document.createElement('span');
    exactChip.className = 'tf-led-chip';
    this.ledExactEl = document.createElement('span');
    this.ledExactEl.className = 'tf-led-dot tf-led-orange';
    this.ledExactLabelEl = document.createElement('span');
    this.ledExactLabelEl.textContent = 'EXACT-ZERO';
    exactChip.append(this.ledExactEl, this.ledExactLabelEl);

    ledStrip.append(bullseyeChip, tenForgeChip, exactChip);

    this.evalNoteEl = document.createElement('span');
    this.evalNoteEl.className = 'tf-eval-note';
    this.evalNoteEl.textContent = 'SNAP BLOCKS TO MATCH TILE GAP';

    readoutZone.append(this.equationFlap.element, ledStrip, this.evalNoteEl);

    // --- Zone 4: Far-Right Signal Orange [ENTER · FIRE] Trigger Keycap ---
    const fireZone = document.createElement('div');
    fireZone.className = 'tf-fire-zone';

    this.fireBtn = document.createElement('button');
    this.fireBtn.type = 'button';
    this.fireBtn.className = 'tf-keycap tf-key-fire';
    const fireSub = document.createElement('span');
    fireSub.className = 'tf-fire-sub';
    fireSub.textContent = '[ENTER]';
    const fireMain = document.createElement('span');
    fireMain.className = 'tf-fire-main';
    fireMain.textContent = 'FIRE';
    this.fireBtn.append(fireSub, fireMain);
    this.fireBtn.addEventListener('click', () => this.callbacks.onFireClick());

    this.clearBtn = document.createElement('button');
    this.clearBtn.type = 'button';
    this.clearBtn.className = 'tf-micro-key tf-clear-key';
    this.clearBtn.textContent = 'CLR RAIL';
    this.clearBtn.addEventListener('click', () => this.callbacks.onClearClick());

    fireZone.append(this.fireBtn, this.clearBtn);

    deckBody.append(railZone, keysZone, readoutZone, fireZone);
    chassis.append(deckHeader, deckBody);
    this.bottomContainer.appendChild(chassis);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.muteToggleBtn.classList.toggle('is-muted', muted);
    this.muteToggleBtn.setAttribute('aria-pressed', String(muted));
    this.muteStateEl.textContent = muted ? 'MUTED' : 'SFX ON';
  }

  public setVisible(topVisible: boolean, bottomVisible: boolean): void {
    this.topContainer.hidden = !topVisible;
    this.bottomContainer.hidden = !bottomVisible;
  }

  public updateOverworld(save: TenfoldSaveData, zoneLabel: string): void {
    this.topContainer.hidden = false;
    this.bottomContainer.hidden = true;

    const lead = save.squad[0];
    const hp = lead ? lead.hp : 15;
    const maxHp = lead ? lead.maxHp : 15;
    const leadName = lead ? lead.name.toUpperCase() : 'TAPELASH';

    this.activeFiguraLabelEl.textContent = `UNIT 01 · ${leadName}`;
    this.abacusTextEl.textContent = '×1';
    this.abacusLedEl.classList.remove('is-boosted');

    this.updateHpPips(hp, maxHp);
    this.updatePatchButton(save.inventory.tapePatches, hp < maxHp);
    this.updateCozyControl(save.cozyMode);

    this.modePillEl.textContent = `OVERWORLD · ${zoneLabel.toUpperCase()}`;
    this.retreatBtn.hidden = true;

    this.targetFlap.setText(zoneLabel.slice(0, 16));
    this.targetSubLabelEl.textContent = 'POP-UP DIORAMA';
    this.targetPipWrapEl.hidden = true;
    this.overworldSummaryEl.hidden = false;
    this.overworldSummaryEl.textContent = `MITES ${pad2(save.unitMiteCount)}/10 · EXACT-0 STREAK ${pad2(save.stats.exactZeroStreak)}`;

    this.updateStampsFolio(save);
  }

  public updateBattle(battle: BattleState, save: TenfoldSaveData): void {
    this.topContainer.hidden = false;
    this.bottomContainer.hidden = false;

    const player = battle.player;
    const enemy = battle.enemies[battle.activeEnemyIndex] ?? battle.enemies[0];
    const isPlayerInput = battle.phase === 'player_input';

    // Top Left Pod
    this.activeFiguraLabelEl.textContent = `UNIT 01 · ${player.name.toUpperCase()}`;
    this.abacusTextEl.textContent = `×${battle.abacusMultiplier} · T${battle.tenCharge}`;
    this.abacusLedEl.classList.toggle('is-boosted', battle.abacusMultiplier > 1);

    this.updateHpPips(player.hp, player.maxHp);
    this.updatePatchButton(
      save.inventory.tapePatches,
      isPlayerInput && player.hp < player.maxHp
    );
    this.updateCozyControl(battle.cozyMode);

    // Top Center
    const gap = enemy ? Math.max(0, Math.abs(enemy.col - player.col)) : 0;
    this.modePillEl.textContent = `BATTLE · TURN ${pad2(battle.turn)} · GAP ${pad2(gap)}`;
    this.retreatBtn.hidden = false;
    this.retreatBtn.disabled = battle.phase === 'animating';

    // Top Right Pod
    this.targetPipWrapEl.hidden = false;
    this.overworldSummaryEl.hidden = true;

    if (enemy) {
      const targetText =
        enemy.captureMode === 'exact_ten' ? 'TARGET: EXACT 10' : 'TARGET: EXACT 0 ';
      this.targetFlap.setText(targetText);
      const multiTag =
        battle.enemies.length > 1
          ? ` [${battle.activeEnemyIndex + 1}/${battle.enemies.length}]`
          : '';
      this.targetSubLabelEl.textContent = `${enemy.name.toUpperCase()}${multiTag} · COL ${pad2(enemy.col)} · STAB ${enemy.stability}/${enemy.maxStability}`;
      this.updateStabilityAndArmorPips(enemy.stability, enemy.maxStability, enemy.armor);
      this.ledExactLabelEl.textContent =
        enemy.captureMode === 'exact_ten' ? 'EXACT-10' : 'EXACT-ZERO';
    } else {
      this.targetFlap.setText('TARGET: CLEARED ');
      this.targetSubLabelEl.textContent = 'STAGE COMPLETE';
      this.updateStabilityAndArmorPips(0, 10, 0);
    }

    this.updateStampsFolio(save);

    // --- Bottom Deck: Magnetic Rail Blocks ---
    this.railBlockIds.clear();
    for (let i = 0; i < battle.rail.length; i += 1) {
      const token = battle.rail[i];
      if (token.kind === 'block') {
        this.railBlockIds.add(token.block.id);
      }
    }

    let splitTargetValue = 0;
    let canFuseTen = battle.tenCharge >= 10;

    for (let i = 0; i < MAX_RAIL_SLOTS; i += 1) {
      const slot = this.blockSlots[i];
      if (i < battle.hand.length) {
        const block = battle.hand[i];
        const clampedVal = Math.max(1, Math.min(10, Math.round(block.value)));
        const onRail = this.railBlockIds.has(block.id);
        const isSplitSelected = battle.splitPendingBlockId === block.id;
        const isTen = Boolean(block.isTenRod || clampedVal === 10);

        if (isSplitSelected) {
          splitTargetValue = clampedVal;
        }

        slot.button.hidden = false;
        slot.button.dataset.blockId = block.id;
        slot.button.dataset.value = String(clampedVal);
        slot.button.style.width = `${clampedVal * 24}px`;
        slot.button.style.backgroundColor = `var(--tf-block-${clampedVal})`;
        slot.button.disabled = !isPlayerInput || onRail;

        slot.button.classList.toggle('is-ten-rod', isTen);
        slot.button.classList.toggle('is-on-rail', onRail);
        slot.button.classList.toggle('is-split-selected', isSplitSelected);
        slot.button.classList.toggle('is-dark-ink', clampedVal === 1 || clampedVal === 5 || clampedVal === 10);

        slot.numEl.textContent = `[${block.value}]`;
        if (isTen) {
          slot.tagEl.textContent = '10-ROD';
        } else if (block.sticker === 'doubler') {
          slot.tagEl.textContent = '×2';
        } else if (block.sticker === 'ten_magnet') {
          slot.tagEl.textContent = 'MAG';
        } else if (block.sticker === 'even_polish') {
          slot.tagEl.textContent = 'EVN';
        } else if (block.splitFrom) {
          slot.tagEl.textContent = `/${block.splitFrom}`;
        } else {
          slot.tagEl.textContent = '';
        }
      } else {
        slot.button.hidden = true;
        slot.button.dataset.blockId = '';
      }
    }

    // Check if any pair of available blocks in hand sums to 10
    if (!canFuseTen) {
      for (let i = 0; i < battle.hand.length && !canFuseTen; i += 1) {
        const a = battle.hand[i];
        if (this.railBlockIds.has(a.id)) continue;
        for (let j = i + 1; j < battle.hand.length; j += 1) {
          const b = battle.hand[j];
          if (this.railBlockIds.has(b.id)) continue;
          if (a.value + b.value === 10) {
            canFuseTen = true;
            break;
          }
        }
      }
    }

    // --- PBT Mechanical Keycaps ---
    const lastToken = battle.rail[battle.rail.length - 1];
    const expectsOp = lastToken?.kind === 'block';
    this.opAddBtn.disabled = !isPlayerInput || !expectsOp;
    this.opSubBtn.disabled = !isPlayerInput || !expectsOp;
    this.opArrayBtn.disabled = !isPlayerInput || !battle.arrayUnlocked || !expectsOp;
    this.opArrayBtn.classList.toggle('is-locked', !battle.arrayUnlocked);

    this.splitBtn.disabled = !isPlayerInput || battle.hand.length === 0;
    this.splitBtn.classList.toggle('is-active', battle.splitPendingBlockId !== null);

    this.fuseBtn.disabled = !isPlayerInput || !canFuseTen;
    this.fuseBtn.classList.toggle('is-ready', isPlayerInput && canFuseTen);

    this.undoBtn.disabled =
      !isPlayerInput || (battle.rail.length === 0 && battle.splitPendingBlockId === null);
    this.clearBtn.disabled = !isPlayerInput || battle.rail.length === 0;

    // --- Pre-allocated Split-Choice Bar ---
    const splitActive = isPlayerInput && battle.splitPendingBlockId !== null && splitTargetValue > 1;
    this.splitBarEl.hidden = !splitActive;
    if (splitActive) {
      this.splitBarPromptEl.textContent = `SPLIT [${splitTargetValue}] INTO:`;
      for (let d = 1; d <= 9; d += 1) {
        const btn = this.splitDigitBtns[d - 1];
        btn.hidden = d >= splitTargetValue;
        btn.disabled = !splitActive;
      }
    }

    // --- Split-Flap Equation Readout & Status LEDs ---
    const evalState = battle.lastEvaluation;
    const flapText =
      evalState.displayFlap && evalState.displayFlap.trim().length > 0
        ? evalState.displayFlap
        : this.formatFallbackRail(battle);
    this.equationFlap.setText(flapText);

    const exactPrimed = evalState.willExactZeroCapture || evalState.willExactTenCapture;
    this.ledBullseyeEl.classList.toggle('is-lit', evalState.valid && evalState.isBullseye);
    this.ledTenForgeEl.classList.toggle('is-lit', evalState.valid && evalState.hasTenForge);
    this.ledExactEl.classList.toggle('is-lit', evalState.valid && exactPrimed);

    if (evalState.errorReason) {
      this.evalNoteEl.textContent = evalState.errorReason.toUpperCase();
      this.evalNoteEl.className = 'tf-eval-note is-warn';
    } else if (evalState.valid) {
      if (exactPrimed) {
        const capTag = evalState.willExactTenCapture ? 'EXACT-10 CAPTURE!' : 'EXACT-ZERO CAPTURE!';
        this.evalNoteEl.textContent = `${capTag} · FORCE ${pad2(evalState.damagePreview)}`;
        this.evalNoteEl.className = 'tf-eval-note is-exact';
      } else if (evalState.willTriggerMercyRemainder) {
        this.evalNoteEl.textContent = `OVERSHOOT +${evalState.overshoot} · REMAINDER MERCY (NO PENALTY)`;
        this.evalNoteEl.className = 'tf-eval-note is-warn';
      } else if (evalState.isBullseye) {
        const forgeTxt = evalState.hasTenForge ? ` · TEN-FORGE +${evalState.tenForgeBonus}` : '';
        this.evalNoteEl.textContent = `BULLSEYE GAP ${pad2(evalState.gap)} · FORCE ${pad2(evalState.damagePreview)}${forgeTxt}`;
        this.evalNoteEl.className = 'tf-eval-note is-bullseye';
      } else {
        this.evalNoteEl.textContent = `RESULT ${evalState.result ?? '--'} · GAP ${pad2(evalState.gap)} · FORCE ${pad2(evalState.damagePreview)}`;
        this.evalNoteEl.className = 'tf-eval-note';
      }
    } else {
      this.evalNoteEl.textContent = `GAP ${pad2(gap)} · SELECT BLOCKS TO BUILD EQUATION`;
      this.evalNoteEl.className = 'tf-eval-note';
    }

    // --- Signal Orange [ENTER · FIRE] Keycap ---
    const canFire = isPlayerInput && evalState.valid;
    this.fireBtn.disabled = !canFire;
    this.fireBtn.classList.toggle('is-primed', canFire && (evalState.isBullseye || exactPrimed));

    if (battle.phase === 'balance_latch') {
      this.handHintEl.textContent = 'BALANCE LATCH ACTIVE — TYPE MISSING DIGIT 0-9!';
    } else if (splitActive) {
      this.handHintEl.textContent = `PRESS DIGIT 1-${splitTargetValue - 1} TO SPLIT BLOCK`;
    } else {
      this.handHintEl.textContent =
        'KEYS: [1-9] BLOCK · [+/-] OP · [S] SPLIT · [F] FUSE · [ENTER] FIRE';
    }
  }

  private createKeycap(
    label: string,
    className: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private updateHpPips(hp: number, maxHp: number): void {
    const safeMax = Math.max(1, Math.min(MAX_HP_PIPS, Math.round(maxHp)));
    const safeHp = Math.max(0, Math.min(safeMax, Math.round(hp)));
    const isLow = safeHp <= Math.ceil(safeMax * 0.25);

    this.hpFlap.setText(`HP ${pad2(safeHp)}`);
    this.hpNumericEl.textContent = `${pad2(safeHp)}/${pad2(safeMax)}`;

    for (let r = 0; r < this.playerHpRows.length; r += 1) {
      const rowStart = r * 10;
      this.playerHpRows[r].hidden = rowStart >= safeMax;
      for (let c = 0; c < 10; c += 1) {
        const idx = rowStart + c;
        const pip = this.playerHpPips[idx];
        pip.hidden = idx >= safeMax;
        pip.classList.toggle('is-filled', idx < safeHp);
        pip.classList.toggle('is-low', isLow && idx < safeHp);
      }
    }
  }

  private updateStabilityAndArmorPips(
    stability: number,
    maxStability: number,
    armor: number
  ): void {
    const safeMax = Math.max(1, Math.min(MAX_STABILITY_PIPS, Math.round(maxStability)));
    const safeStab = Math.max(0, Math.min(safeMax, Math.round(stability)));
    const safeArmor = Math.max(0, Math.min(MAX_ARMOR_PIPS, Math.round(armor)));

    for (let r = 0; r < this.stabilityRows.length; r += 1) {
      const rowStart = r * 10;
      this.stabilityRows[r].hidden = rowStart >= safeMax;
      for (let c = 0; c < 10; c += 1) {
        const idx = rowStart + c;
        const pip = this.stabilityPips[idx];
        pip.hidden = idx >= safeMax;
        pip.classList.toggle('is-filled', idx < safeStab);
      }
    }

    this.armorRowEl.hidden = safeArmor <= 0;
    for (let c = 0; c < MAX_ARMOR_PIPS; c += 1) {
      const pip = this.armorPips[c];
      pip.hidden = c >= safeArmor;
      pip.classList.toggle('is-filled', c < safeArmor);
    }
  }

  private updatePatchButton(patchCount: number, canUse: boolean): void {
    this.patchBtn.textContent = `[H] PATCH ×${patchCount}`;
    this.patchBtn.disabled = patchCount <= 0 || !canUse;
    this.patchBtn.classList.toggle('is-available', patchCount > 0 && canUse);
  }

  private updateCozyControl(cozyMode: boolean): void {
    this.cozyToggleBtn.classList.toggle('is-on', cozyMode);
    this.cozyToggleBtn.setAttribute('aria-pressed', String(cozyMode));
    this.cozyStateEl.textContent = cozyMode ? 'COZY ON' : 'COZY OFF';
  }

  private updateStampsFolio(save: TenfoldSaveData): void {
    let capturedCount = 0;
    for (const key in save.folio) {
      if (save.folio[key]?.captured) {
        capturedCount += 1;
      }
    }
    this.stampsFolioEl.textContent = `${pad3(save.stamps)} STAMPS · FOLIO ${pad2(capturedCount)}/${TOTAL_LOCKED_ROSTER}`;
  }

  private formatFallbackRail(battle: BattleState): string {
    if (battle.rail.length === 0) {
      return 'SELECT BLOCKS FOR EQUATION  ';
    }
    let out = '';
    for (let i = 0; i < battle.rail.length; i += 1) {
      const tok = battle.rail[i];
      if (i > 0) out += ' ';
      if (tok.kind === 'block') {
        out += pad2(tok.block.value);
      } else {
        out += tok.op === 'x' ? '×' : tok.op;
      }
    }
    return out;
  }
}
