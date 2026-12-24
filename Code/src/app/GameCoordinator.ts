import type {
  BattleState,
  DraftClassId,
  DraftRunState,
  FiguraBlueprint,
  GameMode,
  GradeLevel,
  OverworldState,
  OverworldStationId,
  RailOp,
  TenfoldSaveData,
  TenfoldSnapshot,
  VisualTheme,
} from '../contracts/tenfold.types.ts';
import {
  DRAFT_CLASSES,
  FIGURA_BLUEPRINTS,
  FIGURA_BY_ID,
  GACHAPON_CATALOG,
  SIX_ZONE_MANIFEST,
  TOTAL_LOCKED_ROSTER,
  ZONE1_STATIONS,
} from '../data/zone1.manifest.ts';
import { SoundPool } from '../audio/SoundPool.ts';
import { installTenfoldAPI, type CustomDraftOptions } from '../bridge/TenfoldAPI.ts';
import { TenfoldHostBus } from '../bridge/TenfoldHost.ts';
import { applyVisualTheme, parseVisualTheme } from '../bridge/ThemeHarmonizer.ts';
import {
  addBlockFromHandToRail,
  addDigitToRail,
  beginSplitMode,
  cancelSplitMode,
  clearRail,
  createBattleState,
  fireEquation,
  fuseTenRod,
  getActiveEnemy,
  getTacticalGap,
  pushOperator,
  selectEnemyTarget,
  setBattleGradeLevel,
  setCozyMode,
  submitLatchDigit,
  tickLatch,
  undoLastRailToken,
  useTapePatch,
  type FireEquationOptions,
  type LatchResolutionOptions,
} from '../engine/combat/BattleEngine.ts';
import { AdaptiveBlockDealer } from '../engine/dealer/AdaptiveDealer.ts';
import {
  getBridgePuzzleForGrade,
  getGradeProfile,
  normalizeGradeLevel,
  parseGradeLevelFromSearch,
  scaleEnemyStatsForGrade,
} from '../engine/progression/GradeDifficulty.ts';
import {
  buyGachaponItem,
  completeDraftNode,
  createDraftRun,
  createInitialOverworldState,
  createInitialSave,
  createSquadMemberFromBlueprint,
  fuseUnitMitesToRodtower,
  healSquadAtOrigamiPress,
  recordBattleOutcome,
  unlockOverworldBridge,
} from '../engine/progression/ProgressionEngine.ts';
import { IndexedDbStore } from '../persistence/IndexedDbStore.ts';
import { CutoutAtlasCache } from '../renderer/CutoutAtlasCache.ts';
import { DioramaBattleScene } from '../scenes/DioramaBattleScene.ts';
import { OverworldScene } from '../scenes/OverworldScene.ts';
import { BalanceLatchOverlay } from '../ui/BalanceLatchOverlay.ts';
import { FiguraFolioBinder } from '../ui/FiguraFolioBinder.ts';
import { KeyboardController } from '../ui/KeyboardController.ts';
import { OpTenDeck } from '../ui/OpTenDeck.ts';

type StationModalKind =
  | { kind: 'origami_press'; feedback?: string }
  | { kind: 'gachapon_shop'; feedback?: string }
  | { kind: 'architect_studio' }
  | { kind: 'bridge_lock_1' | 'bridge_lock_2'; feedback?: string; unlocked?: boolean }
  | {
      kind: 'battle_result';
      phase: 'victory' | 'captured' | 'defeat';
      enemyNames: string;
      rewardStamps: number;
      capturedBlueprintId: string | null;
      capturedFoil: boolean;
      fromDraftNodeIndex: number | null;
      summaryLine: string;
    };

const STAGE_W = 1280;
const STAGE_H = 800;

const ZONE1_SFX_PRELOAD = [
  'block_snap',
  'bullseye_chime',
  'cardstock_fold',
  'domino_clack',
  'exact_zero_stamp',
  'gachapon_crank',
  'latch_lock',
  'paper_flip',
  'split_flap_tick',
  'tape_zip',
];

function getRequiredElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`TENFOLD mount error: missing #${id}`);
  }
  return el as T;
}

export class GameCoordinator {
  private readonly appRoot: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private readonly hudTopEl: HTMLElement;
  private readonly hudBottomEl: HTMLElement;
  private readonly latchOverlayEl: HTMLElement;
  private readonly overworldBarEl: HTMLElement;
  private readonly stationOverlayEl: HTMLElement;
  private readonly draftsOverlayEl: HTMLElement;
  private readonly folioModalEl: HTMLElement;
  private readonly titleOverlayEl: HTMLElement;

  private readonly store = new IndexedDbStore();
  private readonly hostBus = new TenfoldHostBus().installOnWindow();
  private readonly dealer = new AdaptiveBlockDealer();
  private readonly atlasCache = new CutoutAtlasCache(20);
  private readonly soundPool = new SoundPool();
  private readonly overworldScene: OverworldScene;
  private readonly battleScene: DioramaBattleScene;

  private readonly opTenDeck: OpTenDeck;
  private readonly latchOverlay: BalanceLatchOverlay;
  private readonly folioBinder: FiguraFolioBinder;
  private readonly keyboard: KeyboardController;

  private visualTheme: VisualTheme = 'default';
  private mode: GameMode = 'title';
  private modeBeforeFolio: GameMode = 'overworld';

  private save: TenfoldSaveData = createInitialSave();
  private overworld: OverworldState;
  private battle: BattleState | null = null;
  private draftRun: DraftRunState | null = null;
  private activeDraftNodeIndex: number | null = null;
  private activeWildSpawnId: string | null = null;
  private stationModal: StationModalKind | null = null;
  private draftsSelectedNodeIndex = 0;
  private draftsNotice = '';

  // Pre-allocated overworld bar nodes (zero per-frame rebuilds)
  private overworldPromptEl!: HTMLSpanElement;
  private overworldBridgeBtn!: HTMLButtonElement;
  private overworldWildBtn!: HTMLButtonElement;

  // Title overlay dynamic nodes
  private titleCozyBtn!: HTMLButtonElement;
  private titleCozyLabelEl!: HTMLSpanElement;
  private titleStatsEl!: HTMLSpanElement;
  private titleGradeSliderEl!: HTMLInputElement;
  private titleGradeBadgeEl!: HTMLSpanElement;
  private titleGradeFocusEl!: HTMLSpanElement;

  // Pre-allocated movement key state for zero-GC 60fps loop
  private readonly moveKeys = { up: false, down: false, left: false, right: false };

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private audioBootstrapped = false;

  constructor() {
    this.appRoot = getRequiredElement<HTMLElement>('tenfold-app');
    this.canvas = getRequiredElement<HTMLCanvasElement>('diorama-canvas');
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('TENFOLD mount error: unable to acquire 2D canvas context');
    }
    this.ctx = context;

    this.hudTopEl = getRequiredElement<HTMLElement>('hud-top');
    this.hudBottomEl = getRequiredElement<HTMLElement>('hud-bottom');
    this.latchOverlayEl = getRequiredElement<HTMLElement>('latch-overlay');
    this.overworldBarEl = getRequiredElement<HTMLElement>('overworld-bar');
    this.stationOverlayEl = getRequiredElement<HTMLElement>('station-overlay');
    this.draftsOverlayEl = getRequiredElement<HTMLElement>('drafts-overlay');
    this.folioModalEl = getRequiredElement<HTMLElement>('folio-modal');
    this.titleOverlayEl = getRequiredElement<HTMLElement>('title-overlay');

    // Theme harmonization from ?visualTheme=obsidian|toybox|fieldcraft|maker
    this.visualTheme = applyVisualTheme(parseVisualTheme(), this.appRoot);

    this.overworld = createInitialOverworldState(this.save);
    this.overworldScene = new OverworldScene(this.atlasCache);
    this.battleScene = new DioramaBattleScene(this.atlasCache);

    // Preload Zone 1 Figuras (15 <= 20 VRAM cap)
    this.atlasCache.preloadZone(FIGURA_BLUEPRINTS.map((bp) => bp.assetId));

    // Pre-allocated OP-TEN HUD & Synthesizer Deck
    this.opTenDeck = new OpTenDeck({
      topContainer: this.hudTopEl,
      bottomContainer: this.hudBottomEl,
      callbacks: {
        onBlockClick: (blockId) => this.handleBlockClick(blockId),
        onOpClick: (op) => this.handleOpInput(op),
        onSplitClick: () => this.handleSplitToggle(),
        onSplitDigit: (digit) => this.handleBattleDigit(digit),
        onFuseTenClick: () => this.handleFuseBattle(),
        onUndoClick: () => this.handleUndo(),
        onClearClick: () => this.handleClearRail(),
        onFireClick: () => this.handleFireEquation(),
        onTapePatchClick: () => this.handleTapePatch(),
        onToggleCozy: () => this.toggleCozyMode(),
        onGradeChange: (grade) => this.setGradeLevel(grade),
        onToggleMute: () => this.toggleMute(),
        onOpenFolio: () => this.toggleFolio(),
        onRetreat: () => this.retreatFromBattle(),
      },
    });

    // Pre-allocated Balance-Latch Counter Overlay
    this.latchOverlay = new BalanceLatchOverlay(this.latchOverlayEl, {
      onDigitInput: (digit) => this.handleLatchDigit(digit),
    });

    // Pre-allocated 3-Ring Archival Figura Folio & Block-Fusion Workbench
    this.folioBinder = new FiguraFolioBinder(this.folioModalEl, {
      onClose: () => this.closeFolio(),
      onSetLead: (blueprintId) => this.handleSetLead(blueprintId),
      onFuseUnitMites: () => this.handleFuseUnitMites(),
      onExportSave: () => this.store.exportSaveJson(this.save),
      onImportSave: (jsonText) => this.handleImportSave(jsonText),
      onToggleCozy: () => this.toggleCozyMode(),
      onGradeChange: (grade) => this.setGradeLevel(grade),
    });

    // Unified Hardware Keyboard Controller
    this.keyboard = new KeyboardController({
      getMode: () => this.mode,
      onDigit: (digit) => this.handleDigitKey(digit),
      onOp: (op) => this.handleOpInput(op),
      onSplit: () => this.handleSplitToggle(),
      onFuse: () => {
        if (this.mode === 'battle') this.handleFuseBattle();
        else if (this.mode === 'folio') this.folioBinder.triggerFuseShortcut();
      },
      onConfirm: () => this.handleConfirmKey(),
      onInteract: () => this.handleInteractKey(),
      onUndo: () => this.handleUndo(),
      onToggleFolio: () => this.toggleFolio(),
      onEscape: () => this.handleEscapeKey(),
      onTapePatch: () => this.handleTapePatch(),
      onToggleCozy: () => this.toggleCozyMode(),
      onCycleLeft: () => this.handleCycle(-1),
      onCycleRight: () => this.handleCycle(1),
    });

    // Build pre-allocated Title & Overworld Bar chrome once
    this.buildTitleOverlay();
    this.buildOverworldBar();
    this.bindInputListeners();

    // Install external window.TenfoldAPI JSON-RPC + JS bridge
    installTenfoldAPI({
      getSnapshot: () => this.getSnapshot(),
      getTacticalGap: () => this.getTacticalGapInfo(),
      getFolio: () => this.save.folio,
      onQueueTargetFacts: (facts) => {
        this.dealer.queueTargetFacts(facts);
      },
      getQueuedFacts: () => this.dealer.getQueuedFacts(),
      startCustomDraft: (opts) => this.startCustomDraftRun(opts),
      getGradeLevel: () => this.save.gradeLevel,
      setGradeLevel: (grade) => this.setGradeLevel(grade),
    });
  }

  public async start(): Promise<void> {
    this.save = await this.store.loadSave(() => createInitialSave());
    const urlGrade = parseGradeLevelFromSearch();
    if (urlGrade !== null && urlGrade !== this.save.gradeLevel) {
      this.save = { ...this.save, gradeLevel: urlGrade };
      this.persistSave();
    }
    if (this.save.missedFacts.length > 0) {
      this.dealer.queueTargetFacts(this.save.missedFacts);
    }
    this.overworld = createInitialOverworldState(this.save);
    this.syncTitleOverlay();
    this.setMode('title');
    this.startLoop();
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.keyboard.destroy();
    this.soundPool.dispose();
  }

  private unlockAudioOnce(): void {
    if (this.audioBootstrapped) return;
    this.audioBootstrapped = true;
    this.soundPool.unlock();
    this.soundPool.preload(ZONE1_SFX_PRELOAD);
    this.soundPool.startMusic('zone1_marimba_loop');
  }

  private bindInputListeners(): void {
    // Unlock WebAudio on first pointer/key gesture
    const gestureUnlock = () => this.unlockAudioOnce();
    window.addEventListener('pointerdown', gestureUnlock, { passive: true });
    window.addEventListener('keydown', gestureUnlock, { passive: true });

    // Title-mode extra hotkeys ([D] Drafts, [TAB] Folio, [C] Cozy)
    window.addEventListener('keydown', (evt) => {
      if (this.mode !== 'title' || evt.ctrlKey || evt.metaKey || evt.altKey) return;
      if (evt.key === 'd' || evt.key === 'D') {
        evt.preventDefault();
        this.openDraftsOverlay();
      } else if (evt.key === 'Tab') {
        evt.preventDefault();
        this.openFolio();
      } else if (evt.key === 'c' || evt.key === 'C') {
        evt.preventDefault();
        this.toggleCozyMode();
      }
    });

    // Canvas click hit-testing for Overworld & Battle
    this.canvas.addEventListener('click', (evt) => {
      this.unlockAudioOnce();
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const canvasX = ((evt.clientX - rect.left) / rect.width) * STAGE_W;
      const canvasY = ((evt.clientY - rect.top) / rect.height) * STAGE_H;

      if (this.mode === 'overworld') {
        const hit = this.overworldScene.hitTest(canvasX, canvasY, this.overworld);
        if (!hit) return;
        if (hit.kind === 'station') {
          this.openStation(hit.id);
        } else if (hit.kind === 'wild') {
          this.startWildBattle(hit.id);
        }
      } else if (this.mode === 'battle' && this.battle) {
        const enemyIdx = this.battleScene.hitTestEnemy(canvasX, canvasY, this.battle);
        if (enemyIdx !== null && enemyIdx !== this.battle.activeEnemyIndex) {
          this.battle = selectEnemyTarget(this.battle, enemyIdx);
          this.soundPool.play('split_flap_tick', 0.6);
          this.opTenDeck.updateBattle(this.battle, this.save);
        }
      }
    });
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      const dtSec = Math.min(0.05, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.updateAndRender(dtSec, nowMs / 1000);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateAndRender(dtSec: number, timeSec: number): void {
    if (this.mode === 'battle' && this.battle) {
      if (this.battle.phase === 'balance_latch' && this.battle.latch) {
        const prevBattle = this.battle;
        const nextBattle = tickLatch(
          this.battle,
          dtSec * 1000,
          this.dealer,
          this.getLatchOptions()
        );
        this.battle = nextBattle;
        this.latchOverlay.update(nextBattle.latch);

        if (prevBattle.phase === 'balance_latch' && nextBattle.phase !== 'balance_latch') {
          this.handleLatchTransitionFx(prevBattle, nextBattle);
        }
      }
      this.battleScene.render(this.ctx, this.battle, timeSec);
      return;
    }

    // Background diorama behind Title, Overworld, Station, Drafts, or Folio
    if (this.mode === 'overworld') {
      const vec = this.keyboard.getMovementVector();
      this.moveKeys.left = vec.dx < -0.1;
      this.moveKeys.right = vec.dx > 0.1;
      this.moveKeys.up = vec.dy < -0.1;
      this.moveKeys.down = vec.dy > 0.1;
      this.overworldScene.update(dtSec, this.overworld, this.moveKeys);
      this.updateOverworldBarState();
    }

    if (this.battle && (this.mode === 'folio' || this.mode === 'station')) {
      this.battleScene.render(this.ctx, this.battle, timeSec);
    } else {
      this.overworldScene.render(this.ctx, this.overworld, timeSec);
    }
  }

  private setMode(nextMode: GameMode): void {
    this.mode = nextMode;
    this.appRoot.setAttribute('data-mode', nextMode);
    this.keyboard.clearHeldKeys();

    this.titleOverlayEl.hidden = nextMode !== 'title';
    this.overworldBarEl.hidden = nextMode !== 'overworld';
    this.stationOverlayEl.hidden = nextMode !== 'station';
    this.draftsOverlayEl.hidden = nextMode !== 'drafts';
    this.folioModalEl.hidden = nextMode !== 'folio';

    if (nextMode === 'title') {
      this.opTenDeck.setVisible(false, false);
      this.latchOverlay.update(null);
      this.syncTitleOverlay();
    } else if (nextMode === 'overworld') {
      this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
      this.latchOverlay.update(null);
      this.updateOverworldBarState();
    } else if (nextMode === 'battle' && this.battle) {
      this.opTenDeck.updateBattle(this.battle, this.save);
      this.latchOverlay.update(this.battle.latch);
    } else if (nextMode === 'station' || nextMode === 'drafts') {
      if (this.battle) {
        this.opTenDeck.updateBattle(this.battle, this.save);
      } else {
        this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
      }
      this.latchOverlay.update(null);
    } else if (nextMode === 'folio') {
      this.latchOverlay.update(null);
    }
  }

  // =========================================================================
  // TITLE OVERLAY (#title-overlay)
  // =========================================================================

  private buildTitleOverlay(): void {
    this.titleOverlayEl.textContent = '';

    const card = document.createElement('div');
    card.className = 'tf-title-card';
    card.style.maxWidth = '740px';
    card.style.padding = '20px 24px';

    const layout = document.createElement('div');
    layout.style.display = 'grid';
    layout.style.gridTemplateColumns = '200px 1fr';
    layout.style.gap = '20px';
    layout.style.alignItems = 'center';
    layout.style.width = '100%';
    layout.style.textAlign = 'left';

    const coverWrap = document.createElement('div');
    coverWrap.style.border = '2px solid var(--tf-ink-carbon)';
    coverWrap.style.borderRadius = '8px';
    coverWrap.style.overflow = 'hidden';
    coverWrap.style.boxShadow = '4px 4px 0 rgba(27,27,27,0.32)';
    coverWrap.style.background = '#1B4D3E';

    const coverImg = document.createElement('img');
    coverImg.src = './assets/cover_2x3.webp';
    coverImg.alt = 'TENFOLD Box Art';
    coverImg.style.display = 'block';
    coverImg.style.width = '100%';
    coverImg.style.height = 'auto';
    coverWrap.appendChild(coverImg);

    const contentCol = document.createElement('div');
    contentCol.style.display = 'flex';
    contentCol.style.flexDirection = 'column';
    contentCol.style.gap = '10px';

    const kicker = document.createElement('span');
    kicker.className = 'tf-mode-pill';
    kicker.style.alignSelf = 'flex-start';
    kicker.textContent = 'BAUHAUS POP-UP STUDIO · OP-TEN CONSOLE';

    const title = document.createElement('h1');
    title.style.margin = '0';
    title.style.fontFamily = 'var(--tf-font-mono)';
    title.style.fontSize = '34px';
    title.style.fontWeight = '900';
    title.style.letterSpacing = '0.08em';
    title.style.lineHeight = '1';
    title.textContent = 'TENFOLD';

    const tagline = document.createElement('p');
    tagline.style.margin = '0';
    tagline.style.fontSize = '13px';
    tagline.style.lineHeight = '1.45';
    tagline.style.color = '#32363E';
    tagline.textContent =
      'Unfold a pop-up papercraft diorama. Snap proportional integer blocks on the magnetic Base-10 rail, parry with Make-10 Balance Latches, and fold-capture Figuras into your 3-ring archival Folio.';

    this.titleStatsEl = document.createElement('span');
    this.titleStatsEl.style.fontFamily = 'var(--tf-font-mono)';
    this.titleStatsEl.style.fontSize = '11px';
    this.titleStatsEl.style.fontWeight = '800';
    this.titleStatsEl.style.color = '#1B4D3E';
    this.titleStatsEl.textContent = 'ZONE 1: TEN-FRAME TABLE · FOLIO 02/150';

    const startBtn = document.createElement('button');
    startBtn.type = 'button';
    startBtn.id = 'btn-title-start';
    startBtn.className = 'tf-keycap tf-key-fire';
    startBtn.style.padding = '11px 14px';
    startBtn.style.fontSize = '13px';
    startBtn.textContent = '[ENTER] UNFOLD ZONE 1: TEN-FRAME TABLE';
    startBtn.addEventListener('click', () => this.enterOverworld());

    const secondaryRow = document.createElement('div');
    secondaryRow.style.display = 'grid';
    secondaryRow.style.gridTemplateColumns = '1fr 1fr';
    secondaryRow.style.gap = '8px';

    const draftsBtn = document.createElement('button');
    draftsBtn.type = 'button';
    draftsBtn.id = 'btn-title-drafts';
    draftsBtn.className = 'tf-keycap';
    draftsBtn.style.background = '#E8EEFA';
    draftsBtn.style.padding = '9px 10px';
    draftsBtn.textContent = '[D] LOOSELEAF DRAFTS (8-NODE)';
    draftsBtn.addEventListener('click', () => {
      this.unlockAudioOnce();
      this.openDraftsOverlay();
    });

    const folioBtn = document.createElement('button');
    folioBtn.type = 'button';
    folioBtn.id = 'btn-title-folio';
    folioBtn.className = 'tf-keycap';
    folioBtn.style.background = '#FFF3D1';
    folioBtn.style.padding = '9px 10px';
    folioBtn.textContent = '[TAB] OPEN FIGURA FOLIO';
    folioBtn.addEventListener('click', () => {
      this.unlockAudioOnce();
      this.openFolio();
    });

    secondaryRow.append(draftsBtn, folioBtn);

    const footerRow = document.createElement('div');
    footerRow.style.display = 'flex';
    footerRow.style.alignItems = 'center';
    footerRow.style.justifyContent = 'space-between';
    footerRow.style.paddingTop = '4px';

    this.titleCozyBtn = document.createElement('button');
    this.titleCozyBtn.type = 'button';
    this.titleCozyBtn.className = 'tf-hw-switch';
    this.titleCozyBtn.setAttribute('aria-pressed', 'false');
    const cTrack = document.createElement('span');
    cTrack.className = 'tf-switch-track';
    const cThumb = document.createElement('span');
    cThumb.className = 'tf-switch-thumb';
    cTrack.appendChild(cThumb);
    this.titleCozyLabelEl = document.createElement('span');
    this.titleCozyLabelEl.className = 'tf-switch-label';
    this.titleCozyLabelEl.textContent = 'COZY STUDIO MODE: OFF';
    this.titleCozyBtn.append(cTrack, this.titleCozyLabelEl);
    this.titleCozyBtn.addEventListener('click', () => this.toggleCozyMode());

    const hint = document.createElement('span');
    hint.style.fontFamily = 'var(--tf-font-mono)';
    hint.style.fontSize = '10px';
    hint.style.fontWeight = '700';
    hint.style.color = '#5C5F66';
    hint.textContent = 'ZERO TIMERS IN COZY MODE';

    footerRow.append(this.titleCozyBtn, hint);

    const titleGradeBox = document.createElement('div');
    titleGradeBox.className = 'tf-title-grade-box';

    const titleGradeHead = document.createElement('div');
    titleGradeHead.className = 'tf-title-grade-head';
    const titleGradeLabel = document.createElement('span');
    titleGradeLabel.textContent = 'MATH DIFFICULTY SLIDER (GRADE 1 → GRADE 3)';
    this.titleGradeBadgeEl = document.createElement('span');
    this.titleGradeBadgeEl.className = 'tf-grade-pill';
    this.titleGradeBadgeEl.textContent = 'G1';
    titleGradeHead.append(titleGradeLabel, this.titleGradeBadgeEl);

    const sliderRow = document.createElement('div');
    sliderRow.className = 'tf-title-grade-slider-row';
    const g1Label = document.createElement('span');
    g1Label.style.fontFamily = 'var(--tf-font-mono)';
    g1Label.style.fontSize = '10px';
    g1Label.style.fontWeight = '900';
    g1Label.textContent = 'G1';

    this.titleGradeSliderEl = document.createElement('input');
    this.titleGradeSliderEl.type = 'range';
    this.titleGradeSliderEl.id = 'title-grade-slider';
    this.titleGradeSliderEl.className = 'tf-grade-range';
    this.titleGradeSliderEl.min = '1';
    this.titleGradeSliderEl.max = '3';
    this.titleGradeSliderEl.step = '0.5';
    this.titleGradeSliderEl.value = '1';
    this.titleGradeSliderEl.setAttribute('aria-label', 'Grade Level Difficulty Slider (Grade 1 to Grade 3)');
    this.titleGradeSliderEl.addEventListener('input', () => {
      this.setGradeLevel(Number(this.titleGradeSliderEl.value));
    });

    const g3Label = document.createElement('span');
    g3Label.style.fontFamily = 'var(--tf-font-mono)';
    g3Label.style.fontSize = '10px';
    g3Label.style.fontWeight = '900';
    g3Label.textContent = 'G3';
    sliderRow.append(g1Label, this.titleGradeSliderEl, g3Label);

    const stopsRow = document.createElement('div');
    stopsRow.className = 'tf-title-grade-stops';
    for (const stopText of ['G1', 'G1+', 'G2', 'G2+', 'G3']) {
      const stop = document.createElement('span');
      stop.textContent = stopText;
      stopsRow.appendChild(stop);
    }

    this.titleGradeFocusEl = document.createElement('span');
    this.titleGradeFocusEl.className = 'tf-title-grade-focus';
    this.titleGradeFocusEl.textContent = 'Grade 1: Subitizing 1-10, Number Bonds to 10 & Gap Counting';

    titleGradeBox.append(titleGradeHead, sliderRow, stopsRow, this.titleGradeFocusEl);

    contentCol.append(
      kicker,
      title,
      tagline,
      this.titleStatsEl,
      titleGradeBox,
      startBtn,
      secondaryRow,
      footerRow
    );

    layout.append(coverWrap, contentCol);
    card.appendChild(layout);
    this.titleOverlayEl.appendChild(card);
  }

  private syncTitleOverlay(): void {
    const capturedCount = Object.values(this.save.folio).filter((e) => e.captured).length;
    const profile = getGradeProfile(this.save.gradeLevel);
    this.titleStatsEl.textContent = `ZONE 1: TEN-FRAME TABLE · ${profile.label.toUpperCase()} · FOLIO ${capturedCount}/${TOTAL_LOCKED_ROSTER} · ${this.save.stamps} STAMPS`;
    this.titleGradeSliderEl.value = String(profile.gradeLevel);
    this.titleGradeBadgeEl.textContent = profile.shortLabel;
    this.titleGradeBadgeEl.classList.toggle('is-high', profile.gradeLevel >= 2.5);
    this.titleGradeFocusEl.textContent = `${profile.label}: ${profile.mathFocus}${profile.arrayUnlocked ? ' · [× ARRAY] UNLOCKED' : ''}`;
    this.titleCozyBtn.classList.toggle('is-on', this.save.cozyMode);
    this.titleCozyBtn.setAttribute('aria-pressed', String(this.save.cozyMode));
    this.titleCozyLabelEl.textContent = this.save.cozyMode
      ? 'COZY STUDIO MODE: ON'
      : 'COZY STUDIO MODE: OFF';
  }

  private enterOverworld(): void {
    this.unlockAudioOnce();
    this.soundPool.play('cardstock_fold', 0.8);
    this.battle = null;
    this.stationModal = null;
    this.setMode('overworld');
  }

  // =========================================================================
  // PRE-ALLOCATED OVERWORLD QUICK BAR (#overworld-bar)
  // =========================================================================

  private buildOverworldBar(): void {
    this.overworldBarEl.textContent = '';

    this.overworldPromptEl = document.createElement('span');
    this.overworldPromptEl.style.color = '#3A3D45';
    this.overworldPromptEl.style.whiteSpace = 'nowrap';
    this.overworldPromptEl.textContent = 'W A S D MOVE · SPACE INTERACT · TAB FOLIO';

    const makeQuickBtn = (id: string, label: string, bg: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = id;
      btn.className = 'tf-micro-key';
      btn.style.background = bg;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        this.unlockAudioOnce();
        onClick();
      });
      return btn;
    };

    const pressBtn = makeQuickBtn('btn-ow-press', 'ORIGAMI PRESS', '#E2F8EE', () =>
      this.openStation('origami_press')
    );
    const shopBtn = makeQuickBtn('btn-ow-shop', 'GACHAPON', '#FFF3D1', () =>
      this.openStation('gachapon_shop')
    );
    this.overworldBridgeBtn = makeQuickBtn('btn-ow-bridge', 'RULER BRIDGE', '#FEF3C7', () =>
      this.openStation('bridge_lock_1')
    );
    this.overworldWildBtn = makeQuickBtn('btn-ow-wild', 'WILD BATTLE', '#FDE5DE', () =>
      this.triggerQuickWildBattle()
    );
    const bossBtn = makeQuickBtn('btn-ow-boss', 'ARCHITECT UNA', '#E8EEFA', () =>
      this.openStation('architect_studio')
    );
    const draftsBtn = makeQuickBtn('btn-ow-drafts', 'DRAFTING TUBE', '#EFECE5', () =>
      this.openDraftsOverlay()
    );
    const folioBtn = makeQuickBtn('btn-ow-folio', '[TAB] FOLIO', '#FFF3D1', () =>
      this.openFolio()
    );

    this.overworldBarEl.append(
      this.overworldPromptEl,
      pressBtn,
      shopBtn,
      this.overworldBridgeBtn,
      this.overworldWildBtn,
      bossBtn,
      draftsBtn,
      folioBtn
    );
  }

  private updateOverworldBarState(): void {
    const bridge1Open = this.overworld.unlockedBridges.includes('bridge_lock_1');
    this.overworldBridgeBtn.textContent = bridge1Open ? 'BRIDGE 1 OPEN' : 'UNFOLD BRIDGE 1';
    this.overworldBridgeBtn.style.background = bridge1Open ? '#D8F3E5' : '#FEF3C7';

    const nextWild = this.findActiveWildSpawn();
    this.overworldWildBtn.textContent = nextWild
      ? `BATTLE ${nextWild.label.split(' ')[0]}`
      : 'RESET WILDS';

    if (this.overworld.nearbyWildId) {
      const sp = this.overworld.spawns.find((s) => s.id === this.overworld.nearbyWildId);
      this.overworldPromptEl.textContent = sp
        ? `NEAR ${sp.label} · [SPACE] UNFOLD BATTLE`
        : 'W A S D MOVE · SPACE INTERACT';
    } else if (this.overworld.nearbyStationId) {
      const st = ZONE1_STATIONS.find((s) => s.id === this.overworld.nearbyStationId);
      this.overworldPromptEl.textContent = st
        ? `NEAR ${st.label} · [SPACE] OPEN`
        : 'W A S D MOVE · SPACE INTERACT';
    } else {
      this.overworldPromptEl.textContent = 'W A S D MOVE · SPACE INTERACT · TAB FOLIO';
    }
  }

  private findActiveWildSpawn() {
    if (this.overworld.nearbyWildId) {
      const near = this.overworld.spawns.find(
        (s) => s.id === this.overworld.nearbyWildId && !s.defeated
      );
      if (near) return near;
    }
    return this.overworld.spawns.find((s) => !s.defeated) ?? null;
  }

  private triggerQuickWildBattle(): void {
    if (!this.overworld.unlockedBridges.includes('bridge_lock_1')) {
      this.openStation('bridge_lock_1');
      return;
    }
    let spawn = this.findActiveWildSpawn();
    if (!spawn) {
      // Respawn plateau Figuras so player can keep practicing/capturing
      for (const s of this.overworld.spawns) {
        s.defeated = false;
      }
      spawn = this.overworld.spawns[0] ?? null;
    }
    if (spawn) {
      this.startWildBattle(spawn.id);
    }
  }

  // =========================================================================
  // OVERWORLD STATIONS & BRIDGE PUZZLES (#station-overlay)
  // =========================================================================

  private openStation(stationId: OverworldStationId): void {
    this.soundPool.play('paper_flip', 0.7);
    if (stationId === 'drafting_tube') {
      this.openDraftsOverlay();
      return;
    }
    if (stationId === 'bridge_lock_1' || stationId === 'bridge_lock_2') {
      const alreadyOpen = this.overworld.unlockedBridges.includes(stationId);
      this.stationModal = {
        kind: stationId,
        unlocked: alreadyOpen,
        feedback: alreadyOpen
          ? 'This 1-10 wooden ruler span is already unfolded across the cut-paper river!'
          : undefined,
      };
    } else {
      this.stationModal = { kind: stationId };
    }
    this.renderStationModal();
    this.setMode('station');
  }

  private closeStationModal(): void {
    const prev = this.stationModal;
    this.stationModal = null;
    this.battle = null;

    if (prev?.kind === 'battle_result' && prev.fromDraftNodeIndex !== null && this.draftRun) {
      this.renderDraftsModal();
      this.setMode('drafts');
      return;
    }
    this.setMode('overworld');
  }

  private renderStationModal(): void {
    const modal = this.stationModal;
    this.stationOverlayEl.textContent = '';
    if (!modal) return;

    const card = document.createElement('div');
    card.className = 'tf-station-card';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.borderBottom = '2px solid var(--tf-ink-carbon)';
    header.style.paddingBottom = '8px';

    const titleEl = document.createElement('h2');
    titleEl.style.margin = '0';
    titleEl.style.fontFamily = 'var(--tf-font-mono)';
    titleEl.style.fontSize = '16px';
    titleEl.style.fontWeight = '900';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tf-micro-key';
    closeBtn.textContent = '[ESC] CLOSE';
    closeBtn.addEventListener('click', () => this.closeStationModal());

    header.append(titleEl, closeBtn);
    card.appendChild(header);

    if (modal.kind === 'origami_press') {
      titleEl.textContent = 'ORIGAMI PRESS STATION — FREE SQUAD RE-CREASE';

      const desc = document.createElement('p');
      desc.style.margin = '0';
      desc.style.fontSize = '13px';
      desc.textContent =
        'Iron out battle creases on the heated balsa press. 100% free full HP restoration for your entire active Squad!';
      card.appendChild(desc);

      const squadList = document.createElement('div');
      squadList.style.display = 'grid';
      squadList.style.gridTemplateColumns = 'repeat(auto-fit, minmax(180px, 1fr))';
      squadList.style.gap = '8px';

      for (const m of this.save.squad) {
        const chip = document.createElement('div');
        chip.style.padding = '8px 10px';
        chip.style.border = '2px solid var(--tf-ink-carbon)';
        chip.style.borderRadius = '8px';
        chip.style.background = '#FAF7F0';
        chip.style.fontFamily = 'var(--tf-font-mono)';
        chip.style.fontSize = '12px';
        chip.style.fontWeight = '800';
        chip.textContent = `${m.name.toUpperCase()} · HP ${m.hp}/${m.maxHp}`;
        squadList.appendChild(chip);
      }
      card.appendChild(squadList);

      if (modal.feedback) {
        const fb = document.createElement('div');
        fb.className = 'tf-latch-cozy-badge';
        fb.textContent = modal.feedback;
        card.appendChild(fb);
      }

      const healBtn = document.createElement('button');
      healBtn.type = 'button';
      healBtn.id = 'btn-station-heal';
      healBtn.className = 'tf-keycap tf-key-fire';
      healBtn.style.padding = '10px 14px';
      healBtn.textContent = '[ENTER] RE-CREASE & HEAL SQUAD (FREE)';
      healBtn.addEventListener('click', () => this.confirmOrigamiPressHeal());
      card.appendChild(healBtn);
    } else if (modal.kind === 'gachapon_shop') {
      titleEl.textContent = `GACHAPON PART SHOP · ${this.save.stamps} FOLIO STAMPS`;

      if (modal.feedback) {
        const fb = document.createElement('div');
        fb.className = 'tf-latch-cozy-badge';
        fb.textContent = modal.feedback;
        card.appendChild(fb);
      }

      const grid = document.createElement('div');
      grid.style.display = 'grid';
      grid.style.gridTemplateColumns = 'repeat(2, 1fr)';
      grid.style.gap = '8px';

      for (const item of GACHAPON_CATALOG) {
        const ownedOutfit =
          item.kind === 'outfit' &&
          item.outfitId &&
          this.save.inventory.outfits.includes(item.outfitId);
        const canAfford = this.save.stamps >= item.cost && !ownedOutfit;

        const row = document.createElement('div');
        row.style.border = '2px solid var(--tf-ink-carbon)';
        row.style.borderRadius = '8px';
        row.style.background = '#FAF7F0';
        row.style.padding = '9px 10px';
        row.style.display = 'flex';
        row.style.flexDirection = 'column';
        row.style.gap = '6px';

        const top = document.createElement('div');
        top.style.display = 'flex';
        top.style.justifyContent = 'space-between';
        top.style.fontFamily = 'var(--tf-font-mono)';
        top.style.fontSize = '12px';
        top.style.fontWeight = '900';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = item.name.toUpperCase();
        const costSpan = document.createElement('span');
        costSpan.style.color = '#D14124';
        costSpan.textContent = ownedOutfit ? 'OWNED' : `${item.cost} STAMPS`;
        top.append(nameSpan, costSpan);

        const desc = document.createElement('span');
        desc.style.fontSize = '11px';
        desc.style.color = '#3A3D45';
        desc.textContent = item.description;

        const buyBtn = document.createElement('button');
        buyBtn.type = 'button';
        buyBtn.className = 'tf-keycap';
        buyBtn.style.background = canAfford ? '#E5A93C' : '#E5E3DC';
        buyBtn.disabled = !canAfford;
        buyBtn.textContent = ownedOutfit ? 'EQUIPPED' : `CRANK CAPSULE (${item.cost})`;
        buyBtn.addEventListener('click', () => {
          const res = buyGachaponItem(this.save, item.id);
          if (res.ok) {
            this.save = res.save;
            this.soundPool.play('gachapon_crank', 0.85);
            this.persistSave();
            this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
            this.stationModal = {
              kind: 'gachapon_shop',
              feedback: `CRANKED ${item.name.toUpperCase()}! (${this.save.stamps} STAMPS LEFT)`,
            };
          } else {
            this.soundPool.play('error', 0.6);
            this.stationModal = {
              kind: 'gachapon_shop',
              feedback: res.reason ?? 'UNABLE TO PURCHASE',
            };
          }
          this.renderStationModal();
        });

        row.append(top, desc, buyBtn);
        grid.appendChild(row);
      }

      card.appendChild(grid);
    } else if (modal.kind === 'bridge_lock_1' || modal.kind === 'bridge_lock_2') {
      const puzzle = getBridgePuzzleForGrade(modal.kind, this.save.gradeLevel);
      titleEl.textContent = puzzle.title;

      const prompt = document.createElement('div');
      prompt.className = 'tf-latch-prompt';
      prompt.textContent = modal.unlocked
        ? `BRIDGE UNFOLDED: [ ${puzzle.solvedEquation} ]`
        : `SOLVE TO UNFOLD RULER: [ ${puzzle.equationPrompt} ]`;
      card.appendChild(prompt);

      const hintEl = document.createElement('div');
      hintEl.style.fontFamily = 'var(--tf-font-mono)';
      hintEl.style.fontSize = '11px';
      hintEl.style.fontWeight = '700';
      hintEl.style.color = '#1B4D3E';
      hintEl.textContent = puzzle.hint;
      card.appendChild(hintEl);

      if (modal.feedback) {
        const fb = document.createElement('div');
        fb.className = modal.unlocked ? 'tf-latch-cozy-badge' : 'tf-latch-result is-miss';
        fb.textContent = modal.feedback;
        card.appendChild(fb);
      }

      if (!modal.unlocked) {
        const keypad = document.createElement('div');
        keypad.className = 'tf-latch-keypad';
        for (let d = 1; d <= 9; d += 1) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tf-keycap tf-latch-key';
          btn.dataset.bridgeDigit = String(d);
          btn.textContent = String(d);
          const digitVal = d;
          btn.addEventListener('click', () => this.submitBridgeDigit(digitVal));
          keypad.appendChild(btn);
        }
        card.appendChild(keypad);
      } else {
        const doneBtn = document.createElement('button');
        doneBtn.type = 'button';
        doneBtn.id = 'btn-bridge-continue';
        doneBtn.className = 'tf-keycap tf-key-fire';
        doneBtn.style.padding = '10px 14px';
        doneBtn.textContent = '[ENTER] CROSS UNFOLDED RULER BRIDGE';
        doneBtn.addEventListener('click', () => this.closeStationModal());
        card.appendChild(doneBtn);
      }
    } else if (modal.kind === 'architect_studio') {
      const gradeProfile = getGradeProfile(this.save.gradeLevel);
      const decaStats = scaleEnemyStatsForGrade(FIGURA_BY_ID.decastag, this.save.gradeLevel, true);
      const triStats = scaleEnemyStatsForGrade(FIGURA_BY_ID.triling, this.save.gradeLevel, true);
      titleEl.textContent = `GRAND ARCHITECT UNA — ${gradeProfile.label.toUpperCase()} STUDIO TRIAL`;

      const desc = document.createElement('p');
      desc.style.margin = '0';
      desc.style.fontSize = '13px';
      desc.style.lineHeight = '1.45';
      desc.textContent =
        'Step into the Hundreds Clockhall to face Architect Una\'s flagship 10-Antler construct, Decastag, flanked by her apprentice Triling across a 2-lane pop-up board. Enemy stats and latches scale to your active Grade Slider!';
      card.appendChild(desc);

      const status = document.createElement('div');
      status.className = 'tf-latch-cozy-badge';
      status.textContent = this.overworld.architectDefeated
        ? `ZONE 1 STUDIO CLEARED (${gradeProfile.shortLabel}) — REMATCH READY!`
        : `TARGET (${gradeProfile.shortLabel}): DECASTAG (STAB ${decaStats.stability}, ARM ${decaStats.armor}) + TRILING (STAB ${triStats.stability}, ARM ${triStats.armor})`;
      card.appendChild(status);

      const launchBtn = document.createElement('button');
      launchBtn.type = 'button';
      launchBtn.id = 'btn-boss-launch';
      launchBtn.className = 'tf-keycap tf-key-fire';
      launchBtn.style.padding = '11px 14px';
      launchBtn.textContent = '[ENTER] CHALLENGE ARCHITECT UNA';
      launchBtn.addEventListener('click', () => this.startBossBattle());
      card.appendChild(launchBtn);
    } else if (modal.kind === 'battle_result') {
      const badgeText =
        modal.phase === 'captured'
          ? modal.capturedFoil
            ? 'FOIL EXACT-ZERO FOLD-CAPTURE!'
            : 'EXACT FOLD-CAPTURE COMPLETE!'
          : modal.phase === 'victory'
            ? 'DIORAMA ENCOUNTER VICTORY!'
            : 'SQUAD CREASED FLAT — REGROUP AT PRESS';
      titleEl.textContent = badgeText;

      const banner = document.createElement('div');
      banner.className =
        modal.phase === 'defeat' ? 'tf-latch-result is-miss' : 'tf-latch-cozy-badge';
      banner.textContent = modal.summaryLine;
      card.appendChild(banner);

      if (modal.capturedBlueprintId) {
        const bp = FIGURA_BY_ID[modal.capturedBlueprintId];
        if (bp) {
          const holo = document.createElement('div');
          holo.className = `tf-holo-stamp${modal.capturedFoil ? ' is-foil' : ''}`;
          holo.textContent = `${bp.name.toUpperCase()} REGISTERED IN 3-RING FOLIO · +${modal.rewardStamps} STAMPS`;
          card.appendChild(holo);
        }
      } else if (modal.rewardStamps > 0) {
        const stampsNote = document.createElement('div');
        stampsNote.style.fontFamily = 'var(--tf-font-mono)';
        stampsNote.style.fontSize = '13px';
        stampsNote.style.fontWeight = '900';
        stampsNote.textContent = `REWARD EARNED: +${modal.rewardStamps} FOLIO STAMPS (TOTAL ${this.save.stamps})`;
        card.appendChild(stampsNote);
      }

      const contBtn = document.createElement('button');
      contBtn.type = 'button';
      contBtn.id = 'btn-battle-continue';
      contBtn.className = 'tf-keycap tf-key-fire';
      contBtn.style.padding = '11px 14px';
      contBtn.textContent =
        modal.fromDraftNodeIndex !== null
          ? '[ENTER / SPACE] RETURN TO LOOSELEAF DRAFTS'
          : '[ENTER / SPACE] CONTINUE TO SPREAD';
      contBtn.addEventListener('click', () => this.closeStationModal());
      card.appendChild(contBtn);
    }

    this.stationOverlayEl.appendChild(card);
  }

  private confirmOrigamiPressHeal(): void {
    this.save = healSquadAtOrigamiPress(this.save);
    this.soundPool.play('bullseye_chime', 0.85);
    this.persistSave();
    this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
    this.stationModal = {
      kind: 'origami_press',
      feedback: 'SQUAD RE-CREASED & RESTORED TO 100% HP!',
    };
    this.renderStationModal();
  }

  private submitBridgeDigit(digit: number): void {
    if (
      !this.stationModal ||
      (this.stationModal.kind !== 'bridge_lock_1' && this.stationModal.kind !== 'bridge_lock_2')
    ) {
      return;
    }
    if (this.stationModal.unlocked) {
      this.closeStationModal();
      return;
    }

    const puzzle = getBridgePuzzleForGrade(this.stationModal.kind, this.save.gradeLevel);
    if (digit === puzzle.answer) {
      const res = unlockOverworldBridge(this.save, this.overworld, this.stationModal.kind);
      this.save = res.save;
      this.overworld = res.overworld;
      this.soundPool.play('bridge_unfold', 0.9);
      this.persistSave();
      this.stationModal = {
        kind: this.stationModal.kind,
        unlocked: true,
        feedback: `EXACT MATCH! ${puzzle.solvedEquation} — WOODEN RULER BRIDGE UNFOLDED!`,
      };
      this.renderStationModal();
    } else {
      this.soundPool.play('error', 0.65);
      this.stationModal = {
        kind: this.stationModal.kind,
        unlocked: false,
        feedback: `Not quite [${digit}]! Solve ${puzzle.equationPrompt} to unfold the ruler bridge.`,
      };
      this.renderStationModal();
    }
  }

  // =========================================================================
  // LOOSELEAF DRAFTS (8-NODE PROCEDURAL ROGUELITE BLUEPRINT) (#drafts-overlay)
  // =========================================================================

  private openDraftsOverlay(existingRun?: DraftRunState): void {
    this.soundPool.play('paper_flip', 0.75);
    if (existingRun) {
      this.draftRun = existingRun;
    } else if (!this.draftRun) {
      this.draftRun = createDraftRun({
        classId: 'origami_folder',
        zoneId: this.save.activeZoneId,
        targetSkill: 'mixed',
        cozyMode: this.save.cozyMode,
        gradeLevel: this.save.gradeLevel,
      });
    }
    this.draftsSelectedNodeIndex = this.draftRun.currentNodeIndex;
    this.renderDraftsModal();
    this.setMode('drafts');
  }

  private startCustomDraftRun(opts: CustomDraftOptions): DraftRunState {
    const classId: DraftClassId = opts.classId ?? 'origami_folder';
    const zoneId = opts.zone ?? 'zone-1';
    const targetSkill = opts.targetSkill ?? 'mixed';
    const cozyMode = opts.cozyMode ?? this.save.cozyMode;
    const gradeLevel =
      opts.gradeLevel !== undefined ? normalizeGradeLevel(opts.gradeLevel) : this.save.gradeLevel;

    if (opts.gradeLevel !== undefined && gradeLevel !== this.save.gradeLevel) {
      this.save = { ...this.save, gradeLevel };
      this.persistSave();
    }

    if (opts.cozyMode !== undefined && opts.cozyMode !== this.save.cozyMode) {
      this.save = { ...this.save, cozyMode: opts.cozyMode };
      if (this.battle) {
        this.battle = setCozyMode(this.battle, opts.cozyMode);
      }
      this.persistSave();
    }

    const run = createDraftRun({
      classId,
      zoneId,
      targetSkill,
      cozyMode,
      gradeLevel,
    });
    this.draftRun = run;
    this.draftsSelectedNodeIndex = 0;
    this.draftsNotice = `CUSTOM DRAFT INITIALIZED · SKILL: ${String(targetSkill).toUpperCase()}`;
    this.battle = null;
    this.stationModal = null;
    this.renderDraftsModal();
    this.setMode('drafts');
    return run;
  }

  private renderDraftsModal(): void {
    this.draftsOverlayEl.textContent = '';
    if (!this.draftRun) return;
    const run = this.draftRun;

    const card = document.createElement('div');
    card.className = 'tf-drafts-card';

    // Header
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.borderBottom = '2px solid var(--tf-ink-carbon)';
    header.style.paddingBottom = '8px';
    header.style.gap = '10px';

    const titleWrap = document.createElement('div');
    const title = document.createElement('h2');
    title.style.margin = '0';
    title.style.fontFamily = 'var(--tf-font-mono)';
    title.style.fontSize = '16px';
    title.style.fontWeight = '900';
    title.textContent = 'THE LOOSELEAF DRAFTS — 8-NODE PROCEDURAL BLUEPRINT';

    const sub = document.createElement('span');
    sub.style.fontFamily = 'var(--tf-font-mono)';
    sub.style.fontSize = '11px';
    sub.style.fontWeight = '700';
    sub.style.color = '#1B4D3E';
    const gradeProfile = getGradeProfile(run.gradeLevel);
    sub.textContent = `ZONE: ${run.zoneId.toUpperCase()} · ${gradeProfile.label.toUpperCase()} · FOCUS: ${String(run.targetSkill).toUpperCase()} · COZY: ${run.cozyMode ? 'ON' : 'OFF'}`;
    titleWrap.append(title, sub);

    const headerActions = document.createElement('div');
    headerActions.style.display = 'flex';
    headerActions.style.alignItems = 'center';
    headerActions.style.gap = '8px';

    const draftGradeWrap = document.createElement('label');
    draftGradeWrap.className = 'tf-grade-slider-wrap';
    const draftGradeBadge = document.createElement('span');
    draftGradeBadge.className = `tf-grade-pill${gradeProfile.gradeLevel >= 2.5 ? ' is-high' : ''}`;
    draftGradeBadge.textContent = gradeProfile.shortLabel;
    const draftGradeSlider = document.createElement('input');
    draftGradeSlider.type = 'range';
    draftGradeSlider.id = 'drafts-grade-slider';
    draftGradeSlider.className = 'tf-grade-range';
    draftGradeSlider.min = '1';
    draftGradeSlider.max = '3';
    draftGradeSlider.step = '0.5';
    draftGradeSlider.value = String(gradeProfile.gradeLevel);
    draftGradeSlider.setAttribute('aria-label', 'Draft Grade Level Slider (Grade 1 to Grade 3)');
    draftGradeSlider.addEventListener('input', () => {
      this.setGradeLevel(Number(draftGradeSlider.value));
    });
    draftGradeWrap.append(draftGradeBadge, draftGradeSlider);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tf-micro-key';
    closeBtn.textContent = '[ESC] EXIT TO SPREAD';
    closeBtn.addEventListener('click', () => this.setMode('overworld'));

    headerActions.append(draftGradeWrap, closeBtn);
    header.append(titleWrap, headerActions);
    card.appendChild(header);

    // 4 Toymaker Kit Classes
    const classGrid = document.createElement('div');
    classGrid.style.display = 'grid';
    classGrid.style.gridTemplateColumns = 'repeat(4, 1fr)';
    classGrid.style.gap = '8px';

    for (const cls of DRAFT_CLASSES) {
      const active = cls.id === run.classId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tf-keycap';
      btn.style.textAlign = 'left';
      btn.style.padding = '8px 9px';
      btn.style.background = active ? '#FFF3D1' : '#FFFFFF';
      btn.style.boxShadow = active
        ? '0 0 0 2px var(--tf-signal-orange), 0 3px 0 var(--tf-ink-carbon)'
        : '0 3px 0 var(--tf-ink-carbon)';
      btn.style.display = 'flex';
      btn.style.flexDirection = 'column';
      btn.style.gap = '3px';

      const cName = document.createElement('span');
      cName.style.fontSize = '11px';
      cName.style.fontWeight = '900';
      cName.textContent = cls.name.toUpperCase();

      const cRelic = document.createElement('span');
      cRelic.style.fontSize = '9px';
      cRelic.style.color = '#2563EB';
      cRelic.textContent = `RELIC: ${cls.relic}`;

      const cPerk = document.createElement('span');
      cPerk.style.fontSize = '10px';
      cPerk.style.fontWeight = '600';
      cPerk.style.fontFamily = 'var(--tf-font-sans)';
      cPerk.style.color = '#3A3D45';
      cPerk.textContent = cls.perk;

      btn.append(cName, cRelic, cPerk);
      btn.addEventListener('click', () => {
        this.soundPool.play('block_snap', 0.65);
        this.draftRun = createDraftRun({
          classId: cls.id,
          zoneId: run.zoneId,
          targetSkill: run.targetSkill,
          cozyMode: this.save.cozyMode,
          gradeLevel: this.save.gradeLevel,
        });
        this.draftsSelectedNodeIndex = 0;
        this.draftsNotice = `EQUIPPED ${cls.name.toUpperCase()} KIT (${cls.relic})`;
        this.renderDraftsModal();
      });

      classGrid.appendChild(btn);
    }
    card.appendChild(classGrid);

    // Relics + Notice strip
    const infoBar = document.createElement('div');
    infoBar.style.display = 'flex';
    infoBar.style.alignItems = 'center';
    infoBar.style.justifyContent = 'space-between';
    infoBar.style.fontFamily = 'var(--tf-font-mono)';
    infoBar.style.fontSize = '11px';
    infoBar.style.fontWeight = '800';
    infoBar.style.padding = '6px 10px';
    infoBar.style.background = '#ECE7DA';
    infoBar.style.border = '1.5px solid var(--tf-ink-carbon)';
    infoBar.style.borderRadius = '6px';

    const relicText = document.createElement('span');
    relicText.textContent = `RELICS: ${run.relics.join(' · ')} | SQUAD: ${run.draftSquadIds.join(', ').toUpperCase()}`;

    const noticeText = document.createElement('span');
    noticeText.style.color = '#1B4D3E';
    noticeText.textContent = run.completed
      ? '8-NODE DRAFT BLUEPRINT CLEARED!'
      : this.draftsNotice || 'SELECT AN UNLOCKED NODE OR PRESS [ENTER]';

    infoBar.append(relicText, noticeText);
    card.appendChild(infoBar);

    // 8-Node Blueprint Map Grid (4x2 connected drafting nodes)
    const nodeGrid = document.createElement('div');
    nodeGrid.style.display = 'grid';
    nodeGrid.style.gridTemplateColumns = 'repeat(4, 1fr)';
    nodeGrid.style.gap = '10px';

    for (const node of run.nodes) {
      const isSelected = node.index === this.draftsSelectedNodeIndex;
      const canLaunch = node.unlocked && !node.completed;

      const nodeBtn = document.createElement('button');
      nodeBtn.type = 'button';
      nodeBtn.className = 'tf-keycap';
      nodeBtn.dataset.draftNode = String(node.index);
      nodeBtn.disabled = !node.unlocked;
      nodeBtn.style.padding = '10px';
      nodeBtn.style.textAlign = 'left';
      nodeBtn.style.display = 'flex';
      nodeBtn.style.flexDirection = 'column';
      nodeBtn.style.gap = '4px';
      nodeBtn.style.background = node.completed
        ? '#D8F3E5'
        : canLaunch
          ? '#FFFFFF'
          : '#E5E3DC';
      if (isSelected && node.unlocked) {
        nodeBtn.style.boxShadow =
          '0 0 0 3px var(--tf-signal-orange), 0 3px 0 var(--tf-ink-carbon)';
      }

      const topRow = document.createElement('div');
      topRow.style.display = 'flex';
      topRow.style.justifyContent = 'space-between';
      topRow.style.fontSize = '10px';
      topRow.style.fontWeight = '900';

      const idxSpan = document.createElement('span');
      idxSpan.textContent = `NODE 0${node.index + 1}`;
      const badge = document.createElement('span');
      badge.style.color = node.completed
        ? '#1B4D3E'
        : canLaunch
          ? '#FF5A1F'
          : '#6B6E75';
      badge.textContent = node.completed ? 'CLEARED' : canLaunch ? 'READY' : 'LOCKED';
      topRow.append(idxSpan, badge);

      const nTitle = document.createElement('span');
      nTitle.style.fontSize = '12px';
      nTitle.style.fontWeight = '900';
      nTitle.textContent = node.title.toUpperCase();

      const nSub = document.createElement('span');
      nSub.style.fontSize = '10px';
      nSub.style.color = '#4A4D54';
      const bpName = node.blueprintId ? FIGURA_BY_ID[node.blueprintId]?.name : null;
      nSub.textContent = bpName
        ? `TARGET: ${bpName.toUpperCase()}`
        : node.kind.replace(/_/g, ' ').toUpperCase();

      nodeBtn.append(topRow, nTitle, nSub);
      nodeBtn.addEventListener('click', () => {
        this.draftsSelectedNodeIndex = node.index;
        if (canLaunch) {
          this.launchDraftNode(node.index);
        } else {
          this.renderDraftsModal();
        }
      });

      nodeGrid.appendChild(nodeBtn);
    }
    card.appendChild(nodeGrid);

    // Bottom launch bar
    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.alignItems = 'center';
    footer.style.justifyContent = 'space-between';
    footer.style.gap = '10px';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'tf-micro-key';
    resetBtn.textContent = 'NEW 8-NODE DRAFT';
    resetBtn.addEventListener('click', () => {
      this.draftRun = createDraftRun({
        classId: run.classId,
        zoneId: run.zoneId,
        targetSkill: run.targetSkill,
        cozyMode: this.save.cozyMode,
        gradeLevel: this.save.gradeLevel,
      });
      this.draftsSelectedNodeIndex = 0;
      this.draftsNotice = 'FRESH 8-NODE BLUEPRINT DRAFTED!';
      this.renderDraftsModal();
    });

    const activeNode = run.nodes[this.draftsSelectedNodeIndex];
    const launchBtn = document.createElement('button');
    launchBtn.type = 'button';
    launchBtn.id = 'btn-draft-launch';
    launchBtn.className = 'tf-keycap tf-key-fire';
    launchBtn.style.padding = '10px 18px';
    launchBtn.disabled = run.completed || !activeNode?.unlocked || activeNode.completed;
    launchBtn.textContent = run.completed
      ? 'DRAFT RUN COMPLETED!'
      : `[ENTER] UNFOLD NODE 0${this.draftsSelectedNodeIndex + 1}: ${activeNode?.title.toUpperCase() ?? ''}`;
    launchBtn.addEventListener('click', () => {
      if (activeNode && activeNode.unlocked && !activeNode.completed) {
        this.launchDraftNode(activeNode.index);
      }
    });

    footer.append(resetBtn, launchBtn);
    card.appendChild(footer);

    this.draftsOverlayEl.appendChild(card);
  }

  private launchDraftNode(nodeIndex: number): void {
    if (!this.draftRun) return;
    const node = this.draftRun.nodes[nodeIndex];
    if (!node || !node.unlocked || node.completed) return;

    if (node.kind === 'origami_press') {
      this.save = healSquadAtOrigamiPress(this.save);
      this.draftRun = completeDraftNode(this.draftRun, nodeIndex);
      this.draftsSelectedNodeIndex = this.draftRun.currentNodeIndex;
      this.draftsNotice = 'ORIGAMI PRESS: SQUAD RESTORED TO 100% HP!';
      this.soundPool.play('bullseye_chime', 0.85);
      this.persistSave();
      this.renderDraftsModal();
      return;
    }

    if (node.kind === 'gachapon_kiosk') {
      this.save = {
        ...this.save,
        stamps: this.save.stamps + 12,
        inventory: {
          ...this.save.inventory,
          tapePatches: this.save.inventory.tapePatches + 1,
        },
      };
      this.draftRun = completeDraftNode(this.draftRun, nodeIndex);
      this.draftsSelectedNodeIndex = this.draftRun.currentNodeIndex;
      this.draftsNotice = 'GACHAPON KIOSK: +1 TAPE-PATCH & +12 STAMPS!';
      this.soundPool.play('gachapon_crank', 0.85);
      this.persistSave();
      this.renderDraftsModal();
      return;
    }

    if (node.kind === 'fusion_anvil') {
      this.save = {
        ...this.save,
        unitMiteCount: this.save.unitMiteCount + 2,
      };
      this.draftRun = completeDraftNode(this.draftRun, nodeIndex);
      this.draftsSelectedNodeIndex = this.draftRun.currentNodeIndex;
      this.draftsNotice = `BASE-10 ANVIL: +2 UNIT-MITES (${this.save.unitMiteCount}/10 FOR RODTOWER-10)!`;
      this.soundPool.play('ten_forge', 0.85);
      this.persistSave();
      this.renderDraftsModal();
      return;
    }

    // Combat Draft Node
    const bp =
      (node.blueprintId && FIGURA_BY_ID[node.blueprintId]) || FIGURA_BY_ID.pipcub;
    const enemies: FiguraBlueprint[] =
      node.kind === 'boss_architect' ? [FIGURA_BY_ID.decastag, FIGURA_BY_ID.triling] : [bp];
    this.activeDraftNodeIndex = nodeIndex;
    this.activeWildSpawnId = null;
    this.startBattle({
      encounterId: `draft-node-${nodeIndex}`,
      encounterKind: node.kind === 'boss_architect' ? 'boss' : 'draft_node',
      enemyBlueprints: enemies,
      lanes: enemies.length > 1 ? 2 : 1,
    });
  }

  // =========================================================================
  // DIORAMA BATTLE LOOP & ACTIONS
  // =========================================================================

  private startWildBattle(spawnId: string): void {
    const spawn = this.overworld.spawns.find((s) => s.id === spawnId);
    if (!spawn) return;
    const bp = FIGURA_BY_ID[spawn.blueprintId];
    if (!bp) return;

    this.activeWildSpawnId = spawn.id;
    this.activeDraftNodeIndex = null;
    this.startBattle({
      encounterId: spawn.id,
      encounterKind: 'wild',
      enemyBlueprints: [bp],
      enemyPositions: [{ col: spawn.col, lane: spawn.lane }],
      lanes: 1,
    });
  }

  private startBossBattle(): void {
    this.activeWildSpawnId = null;
    this.activeDraftNodeIndex = null;
    this.stationModal = null;
    this.startBattle({
      encounterId: 'zone-1-architect-una',
      encounterKind: 'boss',
      enemyBlueprints: [FIGURA_BY_ID.decastag, FIGURA_BY_ID.triling],
      enemyPositions: [
        { col: 8, lane: 0 },
        { col: 6, lane: 1 },
      ],
      lanes: 2,
    });
  }

  private startBattle(opts: {
    encounterId: string;
    encounterKind: 'wild' | 'apprentice' | 'boss' | 'draft_node';
    enemyBlueprints: FiguraBlueprint[];
    enemyPositions?: Array<{ col: number; lane: number }>;
    lanes?: number;
  }): void {
    this.unlockAudioOnce();
    const lead = this.getActiveLeadSquadMember();
    if (lead.hp <= 0) {
      // Auto-patch to full HP if player enters battle while creased flat
      this.save = healSquadAtOrigamiPress(this.save);
    }
    const freshLead = this.getActiveLeadSquadMember();

    const activeGrade = this.draftRun?.active ? this.draftRun.gradeLevel : this.save.gradeLevel;

    this.battle = createBattleState({
      zoneId: this.save.activeZoneId,
      encounterId: opts.encounterId,
      encounterKind: opts.encounterKind,
      playerSquadMember: freshLead,
      enemyBlueprints: opts.enemyBlueprints,
      cozyMode: this.draftRun?.active ? this.draftRun.cozyMode : this.save.cozyMode,
      gradeLevel: activeGrade,
      dealer: this.dealer,
      hasTenMagnet: this.hasTenMagnet(),
      enemyPositions: opts.enemyPositions,
      lanes: opts.lanes,
    });

    const leadEnemy = opts.enemyBlueprints[0];
    this.soundPool.play(leadEnemy?.crySfxId ?? 'cardstock_fold', 0.8);
    this.setMode('battle');
  }

  private getActiveLeadSquadMember() {
    if (this.save.squad.length === 0) {
      this.save.squad.push(createSquadMemberFromBlueprint(FIGURA_BY_ID.tapelash));
    }
    return this.save.squad[0];
  }

  private hasTenMagnet(): boolean {
    return (
      this.save.inventory.stickers.includes('ten_magnet') ||
      this.save.squad.some((m) => m.stickers.includes('ten_magnet'))
    );
  }

  private getFireOptions(): FireEquationOptions {
    const cls = this.activeDraftNodeIndex !== null ? this.draftRun?.classId : undefined;
    return {
      compassBonusMs: this.save.inventory.foilCompasses * 2500 + (cls === 'chrono_watchmaker' ? 3000 : 0),
      zoneNumber: 1,
      hasTenMagnet: this.hasTenMagnet(),
      origamiFolderPerk: cls === 'origami_folder',
      tangramGeometerPerk: cls === 'tangram_geometer',
      base10EngineerPerk: cls === 'base10_engineer',
    };
  }

  private getLatchOptions(): LatchResolutionOptions {
    const cls = this.activeDraftNodeIndex !== null ? this.draftRun?.classId : undefined;
    return {
      hasTenMagnet: this.hasTenMagnet(),
      origamiFolderPerk: cls === 'origami_folder',
      reboundBonus: cls === 'chrono_watchmaker' ? 1 : 0,
    };
  }

  private handleBlockClick(blockId: string): void {
    if (this.mode !== 'battle' || !this.battle || this.battle.phase !== 'player_input') return;
    this.unlockAudioOnce();

    if (this.battle.splitPendingBlockId) {
      const clicked = this.battle.hand.find((b) => b.id === blockId);
      if (clicked && clicked.value >= 2 && clicked.id !== this.battle.splitPendingBlockId) {
        this.battle = beginSplitMode(this.battle, blockId);
        this.soundPool.play('split_flap_tick', 0.65);
        this.opTenDeck.updateBattle(this.battle, this.save);
        return;
      }
    }

    const next = addBlockFromHandToRail(this.battle, blockId);
    if (next !== this.battle) {
      this.battle = next;
      this.soundPool.play('block_snap', 0.8);
      this.opTenDeck.updateBattle(this.battle, this.save);
    }
  }

  private handleBattleDigit(digit: number): void {
    if (!this.battle) return;
    if (this.battle.phase === 'balance_latch') {
      this.handleLatchDigit(digit);
      return;
    }
    if (this.battle.phase !== 'player_input') return;

    const wasSplit = this.battle.splitPendingBlockId !== null;
    const next = addDigitToRail(this.battle, digit);
    if (next !== this.battle) {
      this.battle = next;
      this.soundPool.play(wasSplit ? 'cardstock_fold' : 'block_snap', 0.8);
      this.opTenDeck.updateBattle(this.battle, this.save);
    }
  }

  private handleOpInput(op: RailOp): void {
    if (this.mode !== 'battle' || !this.battle || this.battle.phase !== 'player_input') return;
    const next = pushOperator(this.battle, op);
    if (next !== this.battle) {
      this.battle = next;
      this.soundPool.play('split_flap_tick', 0.7);
      this.opTenDeck.updateBattle(this.battle, this.save);
    }
  }

  private handleSplitToggle(): void {
    if (this.mode !== 'battle' || !this.battle || this.battle.phase !== 'player_input') return;
    if (this.battle.splitPendingBlockId) {
      this.battle = cancelSplitMode(this.battle);
    } else {
      this.battle = beginSplitMode(this.battle);
    }
    this.soundPool.play('paper_flip', 0.7);
    this.opTenDeck.updateBattle(this.battle, this.save);
  }

  private handleFuseBattle(): void {
    if (this.mode !== 'battle' || !this.battle || this.battle.phase !== 'player_input') return;
    const next = fuseTenRod(this.battle);
    if (next !== this.battle) {
      this.battle = next;
      this.soundPool.play('ten_forge', 0.85);
      this.battleScene.triggerTenForgeFx({
        col: 5,
        lane: 0,
        lanes: this.battle.lanes,
        bonus: 2,
      });
      this.opTenDeck.updateBattle(this.battle, this.save);
    }
  }

  private handleUndo(): void {
    if (this.mode !== 'battle' || !this.battle || this.battle.phase !== 'player_input') return;
    if (this.battle.splitPendingBlockId) {
      this.battle = cancelSplitMode(this.battle);
      this.soundPool.play('split_flap_tick', 0.6);
      this.opTenDeck.updateBattle(this.battle, this.save);
      return;
    }
    const next = undoLastRailToken(this.battle);
    if (next !== this.battle) {
      this.battle = next;
      this.soundPool.play('split_flap_tick', 0.65);
      this.opTenDeck.updateBattle(this.battle, this.save);
    }
  }

  private handleClearRail(): void {
    if (this.mode !== 'battle' || !this.battle || this.battle.phase !== 'player_input') return;
    const next = clearRail(this.battle);
    if (next !== this.battle) {
      this.battle = next;
      this.soundPool.play('paper_flip', 0.65);
      this.opTenDeck.updateBattle(this.battle, this.save);
    }
  }

  private handleTapePatch(): void {
    if (this.save.inventory.tapePatches <= 0) {
      this.soundPool.play('error', 0.55);
      return;
    }

    if (this.mode === 'battle' && this.battle && this.battle.phase === 'player_input') {
      if (this.battle.player.hp >= this.battle.player.maxHp) return;
      this.save = {
        ...this.save,
        inventory: {
          ...this.save.inventory,
          tapePatches: this.save.inventory.tapePatches - 1,
        },
      };
      this.battle = useTapePatch(this.battle);
      this.soundPool.play('tape_zip', 0.85);
      this.persistSave();
      this.opTenDeck.updateBattle(this.battle, this.save);
    } else if (this.mode === 'overworld') {
      const lead = this.getActiveLeadSquadMember();
      if (lead.hp >= lead.maxHp) return;
      this.save = {
        ...this.save,
        inventory: {
          ...this.save.inventory,
          tapePatches: this.save.inventory.tapePatches - 1,
        },
        squad: this.save.squad.map((m, idx) =>
          idx === 0 ? { ...m, hp: Math.min(m.maxHp, m.hp + 8) } : m
        ),
      };
      this.soundPool.play('tape_zip', 0.85);
      this.persistSave();
      this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
    }
  }

  private handleFireEquation(): void {
    if (this.mode !== 'battle' || !this.battle || this.battle.phase !== 'player_input') return;

    const prevBattle = this.battle;
    const prevTarget = getActiveEnemy(prevBattle);
    const nextBattle = fireEquation(prevBattle, this.dealer, this.getFireOptions());
    this.battle = nextBattle;

    if (nextBattle.equationsFired === prevBattle.equationsFired) {
      this.soundPool.play('error', 0.65);
      this.opTenDeck.updateBattle(nextBattle, this.save);
      return;
    }

    const evalState = nextBattle.lastEvaluation;
    const nextTarget =
      prevTarget
        ? nextBattle.enemies.find((e) => e.id === prevTarget.id) ?? getActiveEnemy(nextBattle)
        : getActiveEnemy(nextBattle);

    if (evalState.hasTenForge) {
      this.battleScene.triggerTenForgeFx({
        col: prevTarget?.col ?? 5,
        lane: prevTarget?.lane ?? 0,
        lanes: nextBattle.lanes,
        bonus: evalState.tenForgeBonus,
      });
      this.soundPool.play('ten_forge', 0.85);
    }

    if (nextBattle.phase === 'captured') {
      this.battleScene.triggerCaptureFx({
        col: prevTarget?.col ?? 7,
        lane: prevTarget?.lane ?? 0,
        lanes: nextBattle.lanes,
        targetId: prevTarget?.id,
        isFoil: nextBattle.capturedFoil,
        label: evalState.willExactTenCapture ? 'EXACT-10 // FOLDED!' : 'EXACT-ZERO // FOLDED!',
      });
      this.soundPool.play('exact_zero_stamp', 0.9);
    } else {
      this.battleScene.triggerStrikeFx({
        fromCol: prevBattle.player.col,
        toCol: prevTarget?.col ?? 7,
        lane: prevTarget?.lane ?? 0,
        lanes: nextBattle.lanes,
        damage: evalState.damagePreview,
        isBullseye: evalState.isBullseye,
        playerId: prevBattle.player.id,
        targetId: prevTarget?.id,
      });
      this.soundPool.play(evalState.isBullseye ? 'bullseye_chime' : 'block_snap', 0.85);

      const knockedBack = Boolean(prevTarget && nextTarget && nextTarget.col > prevTarget.col);
      const lastEntries = nextBattle.combatLog.slice(-3).join(' ');
      const hadDomino = lastEntries.includes('Domino chain collision');
      const hadCliff = lastEntries.includes('Cardboard cliff slam');
      if (knockedBack || hadDomino || hadCliff) {
        this.battleScene.triggerKnockbackFx({
          fromCol: prevTarget?.col ?? 6,
          toCol: nextTarget?.col ?? 8,
          lane: prevTarget?.lane ?? 0,
          lanes: nextBattle.lanes,
          targetId: prevTarget?.id,
          bonusCollision: hadDomino || hadCliff,
        });
        this.soundPool.play('domino_clack', 0.8);
      }
    }

    this.opTenDeck.updateBattle(nextBattle, this.save);
    this.latchOverlay.update(nextBattle.latch);

    if (nextBattle.phase === 'balance_latch') {
      this.soundPool.play('latch_lock', 0.8);
    } else if (
      nextBattle.phase === 'victory' ||
      nextBattle.phase === 'captured' ||
      nextBattle.phase === 'defeat'
    ) {
      this.finalizeBattle(nextBattle);
    }
  }

  private handleLatchDigit(digit: number): void {
    if (this.mode !== 'battle' || !this.battle || this.battle.phase !== 'balance_latch') return;
    const prevBattle = this.battle;
    const nextBattle = submitLatchDigit(
      prevBattle,
      digit,
      this.dealer,
      this.getLatchOptions()
    );
    this.battle = nextBattle;
    this.latchOverlay.update(nextBattle.latch);
    this.handleLatchTransitionFx(prevBattle, nextBattle);
  }

  private handleLatchTransitionFx(prevBattle: BattleState, nextBattle: BattleState): void {
    const parried = nextBattle.combatLog.some(
      (line, idx) => idx >= prevBattle.combatLog.length && line.includes('BALANCE-LATCH PARRY!')
    );
    const target = getActiveEnemy(prevBattle);

    this.battleScene.triggerLatchFx({
      success: parried,
      col: prevBattle.player.col,
      lane: prevBattle.player.lane,
      lanes: nextBattle.lanes,
      playerId: prevBattle.player.id,
      label: parried ? 'LATCH PARRIED!' : 'GUARD CRACKED!',
    });

    if (parried) {
      this.soundPool.play('bullseye_chime', 0.85);
      if (nextBattle.phase === 'captured') {
        this.battleScene.triggerCaptureFx({
          col: target?.col ?? 7,
          lane: target?.lane ?? 0,
          lanes: nextBattle.lanes,
          targetId: target?.id,
          isFoil: nextBattle.capturedFoil,
        });
        this.soundPool.play('exact_zero_stamp', 0.9);
      }
    } else {
      this.soundPool.play('latch_fail', 0.8);
    }

    this.opTenDeck.updateBattle(nextBattle, this.save);

    if (
      nextBattle.phase === 'victory' ||
      nextBattle.phase === 'captured' ||
      nextBattle.phase === 'defeat'
    ) {
      this.finalizeBattle(nextBattle);
    }
  }

  private finalizeBattle(completedBattle: BattleState): void {
    const prevZonesCleared = this.save.stats.zonesCleared.length;
    this.save = recordBattleOutcome(this.save, completedBattle);

    if (completedBattle.phase === 'captured' || completedBattle.phase === 'victory') {
      if (this.activeWildSpawnId) {
        const sp = this.overworld.spawns.find((s) => s.id === this.activeWildSpawnId);
        if (sp) sp.defeated = true;
      }
      if (completedBattle.encounterKind === 'boss') {
        this.overworld.architectDefeated = true;
      }
    }

    // Emit neutral TenfoldHost milestone events
    if (completedBattle.phase === 'captured') {
      this.hostBus.emit('exact_zero_streak', {
        blueprintId: completedBattle.capturedBlueprintId,
        foil: completedBattle.capturedFoil,
        streak: this.save.stats.exactZeroStreak,
        bestStreak: this.save.stats.bestExactZeroStreak,
        totalExactZeroCaptures: this.save.stats.exactZeroCaptures,
      });
    }

    if (this.save.stats.zonesCleared.length > prevZonesCleared) {
      const zone = SIX_ZONE_MANIFEST.find((z) => z.id === completedBattle.zoneId);
      this.hostBus.emit('zone_cleared', {
        zoneId: completedBattle.zoneId,
        zoneName: zone?.name ?? 'Ten-Frame Table',
        architectName: zone?.architectName ?? 'Architect Una',
        stamps: this.save.stamps,
      });
    }

    // Advance Looseleaf Drafts if this battle was launched from a Draft node
    const fromDraftIdx = this.activeDraftNodeIndex;
    if (
      fromDraftIdx !== null &&
      this.draftRun &&
      (completedBattle.phase === 'victory' || completedBattle.phase === 'captured')
    ) {
      this.draftRun = completeDraftNode(
        this.draftRun,
        fromDraftIdx,
        completedBattle.capturedBlueprintId ?? undefined
      );
      this.draftsSelectedNodeIndex = this.draftRun.currentNodeIndex;
      if (this.draftRun.completed) {
        this.save = {
          ...this.save,
          stamps: this.save.stamps + 50,
          stats: {
            ...this.save.stats,
            draftsCompleted: this.save.stats.draftsCompleted + 1,
          },
        };
        this.draftsNotice = '8-NODE LOOSELEAF DRAFT CLEARED! +50 BONUS STAMPS!';
      } else {
        this.draftsNotice = `NODE 0${fromDraftIdx + 1} CLEARED — NEXT NODE UNLOCKED!`;
      }
    }
    this.activeDraftNodeIndex = null;

    const capturedCount = Object.values(this.save.folio).filter((e) => e.captured).length;
    this.hostBus.emit('session_summary', {
      totalBattles: this.save.stats.totalBattles,
      exactZeroCaptures: this.save.stats.exactZeroCaptures,
      folioCapturedCount: capturedCount,
      stamps: this.save.stamps,
      zoneId: this.save.activeZoneId,
    });

    this.persistSave();

    const enemyNames = completedBattle.enemies.map((e) => e.name).join(' & ');
    const summaryLine =
      completedBattle.combatLog[completedBattle.combatLog.length - 1] ??
      `Encounter finished against ${enemyNames}.`;

    this.stationModal = {
      kind: 'battle_result',
      phase:
        completedBattle.phase === 'captured'
          ? 'captured'
          : completedBattle.phase === 'victory'
            ? 'victory'
            : 'defeat',
      enemyNames,
      rewardStamps: completedBattle.rewardStamps,
      capturedBlueprintId: completedBattle.capturedBlueprintId,
      capturedFoil: completedBattle.capturedFoil,
      fromDraftNodeIndex: fromDraftIdx,
      summaryLine,
    };
    this.renderStationModal();
    this.setMode('station');
  }

  private retreatFromBattle(): void {
    if (!this.battle) return;
    this.soundPool.play('paper_flip', 0.7);
    const wasDraft = this.activeDraftNodeIndex !== null && this.draftRun !== null;
    this.battle = null;
    this.activeWildSpawnId = null;
    this.activeDraftNodeIndex = null;
    this.latchOverlay.update(null);
    if (wasDraft) {
      this.renderDraftsModal();
      this.setMode('drafts');
    } else {
      this.setMode('overworld');
    }
  }

  // =========================================================================
  // 3-RING FIGURA FOLIO & BLOCK-FUSION WORKBENCH (#folio-modal)
  // =========================================================================

  private toggleFolio(): void {
    if (this.mode === 'folio') {
      this.closeFolio();
    } else {
      this.openFolio();
    }
  }

  private openFolio(): void {
    this.unlockAudioOnce();
    this.soundPool.play('paper_flip', 0.8);
    if (this.mode !== 'folio') {
      this.modeBeforeFolio = this.mode;
    }
    this.folioBinder.open(this.save);
    this.setMode('folio');
  }

  private closeFolio(): void {
    this.soundPool.play('paper_flip', 0.7);
    this.folioBinder.close();
    this.setMode(this.modeBeforeFolio);
  }

  private handleFuseUnitMites(): void {
    const res = fuseUnitMitesToRodtower(this.save);
    if (!res.ok) {
      this.soundPool.play('error', 0.65);
      return;
    }
    this.save = res.save;
    this.soundPool.play('ten_forge', 0.9);
    this.hostBus.emit('base10_fusion', {
      resultBlueprintId: 'rodtower10',
      totalFusions: this.save.stats.base10Fusions,
      remainingUnitMites: this.save.unitMiteCount,
    });
    this.persistSave();
    this.folioBinder.update(this.save);
    if (this.battle) {
      this.opTenDeck.updateBattle(this.battle, this.save);
    } else {
      this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
    }
  }

  private handleSetLead(blueprintId: string): void {
    const bp = FIGURA_BY_ID[blueprintId];
    if (!bp || !this.save.folio[blueprintId]?.captured) return;

    const existingIdx = this.save.squad.findIndex((m) => m.blueprintId === blueprintId);
    const nextSquad = [...this.save.squad];
    if (existingIdx > 0) {
      const [chosen] = nextSquad.splice(existingIdx, 1);
      nextSquad.unshift(chosen);
    } else if (existingIdx === -1) {
      const entry = this.save.folio[blueprintId];
      const member = createSquadMemberFromBlueprint(bp, Boolean(entry?.foil));
      nextSquad.unshift(member);
      if (nextSquad.length > 3) {
        nextSquad.pop();
      }
    }

    this.save = { ...this.save, squad: nextSquad };
    this.soundPool.play('block_snap', 0.8);
    this.persistSave();
    this.folioBinder.update(this.save);
    if (!this.battle) {
      this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
    }
  }

  private handleImportSave(jsonText: string): { ok: boolean; message: string } {
    try {
      const imported = this.store.importSaveJson(jsonText, () => createInitialSave());
      this.save = imported;
      this.overworld = createInitialOverworldState(this.save);
      this.persistSave();
      this.folioBinder.update(this.save);
      this.syncTitleOverlay();
      this.soundPool.play('bullseye_chime', 0.8);
      return { ok: true, message: 'Save imported & applied' };
    } catch (err) {
      this.soundPool.play('error', 0.6);
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Invalid save JSON',
      };
    }
  }

  // =========================================================================
  // GLOBAL KEYBOARD DISPATCH & CONTROLS
  // =========================================================================

  private handleDigitKey(digit: number): void {
    if (this.mode === 'battle') {
      this.handleBattleDigit(digit);
    } else if (
      this.mode === 'station' &&
      (this.stationModal?.kind === 'bridge_lock_1' ||
        this.stationModal?.kind === 'bridge_lock_2')
    ) {
      if (digit >= 1 && digit <= 9) {
        this.submitBridgeDigit(digit);
      }
    }
  }

  private handleConfirmKey(): void {
    if (this.mode === 'title') {
      this.enterOverworld();
    } else if (this.mode === 'battle') {
      this.handleFireEquation();
    } else if (this.mode === 'folio') {
      this.folioBinder.setSelectedAsLeadIfPossible();
    } else if (this.mode === 'station' && this.stationModal) {
      if (this.stationModal.kind === 'origami_press') {
        this.confirmOrigamiPressHeal();
      } else if (this.stationModal.kind === 'architect_studio') {
        this.startBossBattle();
      } else if (
        this.stationModal.kind === 'battle_result' ||
        ((this.stationModal.kind === 'bridge_lock_1' ||
          this.stationModal.kind === 'bridge_lock_2') &&
          this.stationModal.unlocked)
      ) {
        this.closeStationModal();
      }
    } else if (this.mode === 'drafts' && this.draftRun) {
      this.launchDraftNode(this.draftsSelectedNodeIndex);
    }
  }

  private handleInteractKey(): void {
    if (this.mode === 'overworld') {
      if (this.overworld.nearbyWildId) {
        this.startWildBattle(this.overworld.nearbyWildId);
      } else if (this.overworld.nearbyStationId) {
        this.openStation(this.overworld.nearbyStationId);
      }
    } else if (this.mode === 'battle') {
      this.handleFireEquation();
    }
  }

  private handleEscapeKey(): void {
    if (this.mode === 'folio') {
      this.closeFolio();
    } else if (this.mode === 'station') {
      this.closeStationModal();
    } else if (this.mode === 'drafts') {
      this.setMode('overworld');
    } else if (this.mode === 'battle') {
      if (this.battle?.splitPendingBlockId) {
        this.handleUndo();
      } else {
        this.retreatFromBattle();
      }
    }
  }

  private handleCycle(delta: -1 | 1): void {
    if (this.mode === 'battle' && this.battle && this.battle.enemies.length > 1) {
      const len = this.battle.enemies.length;
      for (let step = 1; step <= len; step += 1) {
        const idx = (this.battle.activeEnemyIndex + delta * step + len) % len;
        if (this.battle.enemies[idx].stability > 0) {
          this.battle = selectEnemyTarget(this.battle, idx);
          this.soundPool.play('split_flap_tick', 0.65);
          this.opTenDeck.updateBattle(this.battle, this.save);
          break;
        }
      }
    } else if (this.mode === 'folio') {
      this.folioBinder.cycleCard(delta);
      this.soundPool.play('paper_flip', 0.55);
    } else if (this.mode === 'drafts' && this.draftRun) {
      const len = this.draftRun.nodes.length;
      this.draftsSelectedNodeIndex = (this.draftsSelectedNodeIndex + delta + len) % len;
      this.soundPool.play('split_flap_tick', 0.55);
      this.renderDraftsModal();
    }
  }

  private setGradeLevel(rawGrade: number): void {
    const nextGrade: GradeLevel = normalizeGradeLevel(rawGrade);
    if (nextGrade === this.save.gradeLevel && (!this.battle || this.battle.gradeLevel === nextGrade)) {
      return;
    }
    this.save = { ...this.save, gradeLevel: nextGrade };
    if (this.battle) {
      this.battle = setBattleGradeLevel(this.battle, nextGrade);
      this.opTenDeck.updateBattle(this.battle, this.save);
    } else if (this.mode === 'overworld') {
      this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
    }
    if (this.draftRun) {
      this.draftRun = { ...this.draftRun, gradeLevel: nextGrade };
      if (this.mode === 'drafts') {
        this.renderDraftsModal();
      }
    }
    if (this.mode === 'station' && this.stationModal) {
      this.renderStationModal();
    }
    this.folioBinder.update(this.save);
    this.syncTitleOverlay();
    this.soundPool.play('split_flap_tick', 0.65);
    this.persistSave();
  }

  private toggleCozyMode(): void {
    const nextCozy = !this.save.cozyMode;
    this.save = { ...this.save, cozyMode: nextCozy };
    if (this.battle) {
      this.battle = setCozyMode(this.battle, nextCozy);
      this.opTenDeck.updateBattle(this.battle, this.save);
      this.latchOverlay.update(this.battle.latch);
    } else if (this.mode === 'overworld') {
      this.opTenDeck.updateOverworld(this.save, `${this.overworld.plazaTitle} · Z1`);
    }
    if (this.draftRun) {
      this.draftRun = { ...this.draftRun, cozyMode: nextCozy };
      if (this.mode === 'drafts') {
        this.renderDraftsModal();
      }
    }
    this.folioBinder.update(this.save);
    this.syncTitleOverlay();
    this.soundPool.play('split_flap_tick', 0.7);
    this.persistSave();
  }

  private toggleMute(): void {
    this.soundPool.setMuted(!this.soundPool.isMuted());
  }

  private persistSave(): void {
    void this.store.saveGame(this.save);
  }

  // =========================================================================
  // TENFOLD API SNAPSHOT & BOARD INSPECTION
  // =========================================================================

  private getSnapshot(): TenfoldSnapshot {
    const capturedCount = Object.values(this.save.folio).filter((e) => e.captured).length;
    const activeEnemy = this.battle ? getActiveEnemy(this.battle) : null;

    return {
      mode: this.mode,
      visualTheme: this.visualTheme,
      zoneId: this.save.activeZoneId,
      stamps: this.save.stamps,
      cozyMode: this.save.cozyMode,
      gradeLevel: this.save.gradeLevel,
      folioCapturedCount: capturedCount,
      folioTotalRoster: TOTAL_LOCKED_ROSTER,
      unitMiteCount: this.save.unitMiteCount,
      squad: this.save.squad.map((m) => ({ ...m, stickers: [...m.stickers] })),
      queuedFactsCount: this.dealer.getQueuedFacts().length,
      battle: this.battle
        ? {
            active: this.mode === 'battle',
            turn: this.battle.turn,
            phase: this.battle.phase,
            playerCol: this.battle.player.col,
            targetCol: activeEnemy?.col ?? 1,
            gap: getTacticalGap(this.battle),
            targetStability: activeEnemy?.stability ?? 0,
            targetArmor: activeEnemy?.armor ?? 0,
            handValues: this.battle.hand.map((b) => b.value),
            railExpression: this.battle.lastEvaluation.expression,
            tenCharge: this.battle.tenCharge,
            abacusMultiplier: this.battle.abacusMultiplier,
          }
        : null,
      draft: this.draftRun
        ? {
            active: this.draftRun.active,
            currentNodeIndex: this.draftRun.currentNodeIndex,
            completed: this.draftRun.completed,
          }
        : null,
    };
  }

  private getTacticalGapInfo() {
    if (!this.battle) {
      return {
        active: false,
        playerCol: 1,
        targetCol: 1,
        gap: 0,
        targetName: '',
        targetStability: 0,
        targetArmor: 0,
        captureMode: 'exact_zero' as const,
      };
    }

    const enemy = getActiveEnemy(this.battle);
    return {
      active: true,
      playerCol: this.battle.player.col,
      targetCol: enemy?.col ?? 1,
      gap: getTacticalGap(this.battle),
      targetName: enemy?.name ?? '',
      targetStability: enemy?.stability ?? 0,
      targetArmor: enemy?.armor ?? 0,
      captureMode: enemy?.captureMode ?? 'exact_zero',
    };
  }
}
