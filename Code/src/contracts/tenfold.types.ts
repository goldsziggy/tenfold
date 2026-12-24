/**
 * TENFOLD — Locked Shared Contracts (Wave 0 Architect)
 * READ-ONLY for Wave 1 parallel agents.
 */

export type FiguraFamily = 'ORIGAMI' | 'TANGRAM' | 'DOMINO' | 'METROLOG' | 'TEN-BLOCK';

export type MathSkillTag =
  | 'subitize'
  | 'bonds_to_10'
  | 'even_odd'
  | 'gap_counting'
  | 'place_value'
  | 'bridging_10'
  | 'subtraction_diff'
  | 'unbundling'
  | 'arrays'
  | 'clock_coins'
  | 'unit_fractions';

export type VisualTheme = 'default' | 'obsidian' | 'toybox' | 'fieldcraft' | 'maker';

export type GradeLevel = 1 | 1.5 | 2 | 2.5 | 3;

export interface GradeDifficultyProfile {
  gradeLevel: GradeLevel;
  label: string;
  shortLabel: string;
  mathFocus: string;
  arrayUnlocked: boolean;
  dealTenRods: boolean;
  stabilityScale: number;
  armorBonus: number;
  enemyDamageBonus: number;
  playerHpBonus: number;
  latchDurationMs: number;
  latchModes: LatchMode[];
  exactMultipleOfTen: boolean;
  stampMultiplier: number;
}

export type GameMode = 'title' | 'overworld' | 'battle' | 'folio' | 'station' | 'drafts';

export type HingePartId =
  | 'base_torso'
  | 'head_dial'
  | 'fore_limb'
  | 'wing_flap'
  | 'brass_eyelet';

export interface CutoutPartSpec {
  id: HingePartId;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  pivotX: number;
  pivotY: number;
  attachX: number;
  attachY: number;
  zIndex: number;
  swingDeg: number;
  phaseOffset: number;
}

export interface CutoutRigManifest {
  id: string;
  name: string;
  family: FiguraFamily;
  sheetUrl: string;
  sheetWidth: number;
  sheetHeight: number;
  logicalWidth: number;
  logicalHeight: number;
  groundY: number;
  parts: CutoutPartSpec[];
}

export interface FiguraBlueprint {
  id: string;
  folioNumber: number;
  name: string;
  genus: string;
  family: FiguraFamily;
  tier: 1 | 2 | 3;
  zoneId: string;
  mathSkill: MathSkillTag;
  description: string;
  baseHp: number; // 6..40 (countable 10-pip rows)
  baseStability: number; // 5..30
  baseArmor: number; // 0..9
  tensionForce: number; // 1..10
  accuracyRating: number; // 1..10
  captureMode: 'exact_zero' | 'exact_ten';
  assetId: string;
  crySfxId: string;
  evolutionTargetId?: string;
  evolutionCountRequired?: number;
  accentColor: string;
}

export type BlockSticker = 'doubler' | 'even_polish' | 'ten_magnet';

export interface SquadFigura {
  instanceId: string;
  blueprintId: string;
  name: string;
  family: FiguraFamily;
  hp: number;
  maxHp: number;
  armor: number;
  isFoil: boolean;
  stickers: BlockSticker[];
}

export interface SnapBlock {
  id: string;
  value: number; // 1..10 (or fused 10-rod)
  isTenRod?: boolean;
  splitFrom?: number;
  sticker?: BlockSticker;
}

export type RailOp = '+' | '-' | 'x';

export type RailToken =
  | { kind: 'block'; block: SnapBlock }
  | { kind: 'op'; op: RailOp };

export interface EquationEvaluation {
  expression: string;
  displayFlap: string;
  result: number | null;
  valid: boolean;
  errorReason: string | null;
  hasTenForge: boolean;
  tenForgeBonus: number;
  gap: number;
  isBullseye: boolean;
  overshoot: number;
  damagePreview: number;
  willExactZeroCapture: boolean;
  willExactTenCapture: boolean;
  willTriggerMercyRemainder: boolean;
}

export type LatchMode = 'make_10' | 'make_20' | 'sub_to_10' | 'mul_array';

export interface BalanceLatchState {
  active: boolean;
  mode: LatchMode;
  promptLabel: string;
  leftValue: number;
  targetTotal: number;
  missingAnswer: number;
  incomingDamage: number;
  durationMs: number;
  timeRemainingMs: number;
  cozyPaused: boolean;
  resolved: boolean;
  success: boolean;
  enteredValue: number | null;
}

export interface BattleCombatant {
  id: string;
  blueprintId: string;
  name: string;
  family: FiguraFamily;
  assetId: string;
  col: number; // 1..10
  lane: number; // 0..3
  hp: number;
  maxHp: number;
  stability: number;
  maxStability: number;
  armor: number;
  captureMode: 'exact_zero' | 'exact_ten';
  isBoss: boolean;
  isWild: boolean;
  facing: 1 | -1;
}

export type BattlePhase =
  | 'player_input'
  | 'animating'
  | 'balance_latch'
  | 'victory'
  | 'captured'
  | 'defeat';

export type EncounterKind = 'wild' | 'apprentice' | 'boss' | 'draft_node';

export interface BattleState {
  zoneId: string;
  encounterId: string;
  encounterKind: EncounterKind;
  lanes: number;
  turn: number;
  phase: BattlePhase;
  player: BattleCombatant;
  enemies: BattleCombatant[];
  activeEnemyIndex: number;
  hand: SnapBlock[];
  rail: RailToken[];
  splitPendingBlockId: string | null;
  abacusMultiplier: number;
  tenCharge: number;
  arrayUnlocked: boolean;
  splitCountThisEncounter: number;
  backspaceCountThisEncounter: number;
  equationsFired: number;
  cozyMode: boolean;
  gradeLevel: GradeLevel;
  latch: BalanceLatchState | null;
  lastEvaluation: EquationEvaluation;
  combatLog: string[];
  rewardStamps: number;
  capturedBlueprintId: string | null;
  capturedFoil: boolean;
}

export interface TargetFact {
  op: 'add' | 'sub' | 'mul';
  a: number;
  b: number;
  weight?: number;
}

export type OverworldStationId =
  | 'origami_press'
  | 'gachapon_shop'
  | 'architect_studio'
  | 'drafting_tube'
  | 'bridge_lock_1'
  | 'bridge_lock_2';

export interface OverworldStation {
  id: OverworldStationId;
  label: string;
  subtitle: string;
  x: number; // normalized 0..1 on stage
  y: number; // normalized 0..1 on stage
  page: 'left' | 'bridge' | 'right';
  requiresBridgeId?: string;
}

export interface OverworldWildSpawn {
  id: string;
  blueprintId: string;
  label: string;
  subZone: 1 | 2 | 3;
  x: number;
  y: number;
  patrolRadius: number;
  phase: number;
  col: number;
  lane: number;
  defeated: boolean;
}

export interface OverworldState {
  zoneId: string;
  zoneTitle: string;
  plazaTitle: string;
  playerX: number;
  playerY: number;
  playerFacing: 1 | -1;
  playerMoving: boolean;
  unlockedBridges: string[];
  nearbyStationId: OverworldStationId | null;
  nearbyWildId: string | null;
  spawns: OverworldWildSpawn[];
  architectDefeated: boolean;
}

export type DraftClassId =
  | 'origami_folder'
  | 'tangram_geometer'
  | 'base10_engineer'
  | 'chrono_watchmaker';

export type DraftNodeKind =
  | 'wild_diorama'
  | 'fusion_anvil'
  | 'balance_trial'
  | 'gachapon_kiosk'
  | 'origami_press'
  | 'alpha_construct'
  | 'boss_architect';

export interface DraftRunNode {
  index: number; // 0..7
  title: string;
  kind: DraftNodeKind;
  blueprintId?: string;
  completed: boolean;
  unlocked: boolean;
}

export interface DraftRunState {
  active: boolean;
  classId: DraftClassId;
  zoneId: string;
  targetSkill: MathSkillTag | 'mixed';
  cozyMode: boolean;
  gradeLevel: GradeLevel;
  currentNodeIndex: number;
  nodes: DraftRunNode[];
  relics: string[];
  draftSquadIds: string[];
  completed: boolean;
}

export interface FolioEntry {
  blueprintId: string;
  captured: boolean;
  foil: boolean;
  captureCount: number;
  bestPrecision: number;
  unlockedAt: number;
}

export interface GachaponItem {
  id: string;
  name: string;
  kind: 'sticker' | 'tape_patch' | 'compass' | 'outfit';
  cost: number;
  description: string;
  sticker?: BlockSticker;
  outfitId?: string;
}

export interface TenfoldSaveData {
  version: 1;
  savedAt: number;
  stamps: number;
  activeZoneId: string;
  cozyMode: boolean;
  gradeLevel: GradeLevel;
  unlockedZones: string[];
  unlockedBridges: string[];
  squad: SquadFigura[];
  unitMiteCount: number;
  folio: Record<string, FolioEntry>;
  inventory: {
    tapePatches: number;
    foilCompasses: number;
    stickers: BlockSticker[];
    outfits: string[];
    equippedOutfit: string;
  };
  missedFacts: TargetFact[];
  stats: {
    totalBattles: number;
    exactZeroCaptures: number;
    exactZeroStreak: number;
    bestExactZeroStreak: number;
    base10Fusions: number;
    zonesCleared: string[];
    draftsCompleted: number;
  };
}

export interface ZoneManifestEntry {
  id: string;
  number: number;
  name: string;
  plazaName: string;
  gradeBand: string;
  mathFocus: string;
  mechanicSummary: string;
  architectName: string;
  bossAceBlueprintId: string;
  playableInMilestone1: boolean;
}

export type HostMilestoneType =
  | 'zone_cleared'
  | 'exact_zero_streak'
  | 'base10_fusion'
  | 'session_summary';

export interface HostMilestoneEvent {
  event: 'tenfold:milestone';
  type: HostMilestoneType;
  timestamp: number;
  payload: Record<string, unknown>;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
  };
}

export interface TenfoldSnapshot {
  mode: GameMode;
  visualTheme: VisualTheme;
  zoneId: string;
  stamps: number;
  cozyMode: boolean;
  gradeLevel: GradeLevel;
  folioCapturedCount: number;
  folioTotalRoster: number;
  unitMiteCount: number;
  squad: SquadFigura[];
  queuedFactsCount: number;
  battle: {
    active: boolean;
    turn: number;
    phase: BattlePhase;
    playerCol: number;
    targetCol: number;
    gap: number;
    targetStability: number;
    targetArmor: number;
    handValues: number[];
    railExpression: string;
    tenCharge: number;
    abacusMultiplier: number;
  } | null;
  draft: {
    active: boolean;
    currentNodeIndex: number;
    completed: boolean;
  } | null;
}

export interface TenfoldAPIContract {
  version: string;
  state: {
    getSnapshot: () => TenfoldSnapshot;
  };
  board: {
    getTacticalGap: () => {
      active: boolean;
      playerCol: number;
      targetCol: number;
      gap: number;
      targetName: string;
      targetStability: number;
      targetArmor: number;
      captureMode: 'exact_zero' | 'exact_ten';
    };
  };
  blocks: {
    queueTargetFacts: (facts: TargetFact[]) => { queued: number; totalQueue: number };
    getQueuedFacts: () => TargetFact[];
  };
  folio: {
    queryBlueprints: (filter?: {
      family?: FiguraFamily;
      mathSkill?: MathSkillTag;
      capturedOnly?: boolean;
    }) => Array<FiguraBlueprint & { captured: boolean; foil: boolean }>;
  };
  run: {
    startCustomDraft: (opts: {
      zone?: string;
      targetSkill?: MathSkillTag | 'mixed';
      cozyMode?: boolean;
      classId?: DraftClassId;
      gradeLevel?: GradeLevel;
    }) => DraftRunState;
  };
  settings: {
    getGradeLevel: () => GradeLevel;
    setGradeLevel: (gradeLevel: number) => {
      gradeLevel: GradeLevel;
      label: string;
      arrayUnlocked: boolean;
    };
  };
  rpc: (request: JsonRpcRequest) => JsonRpcResponse;
}

declare global {
  interface Window {
    TenfoldAPI?: TenfoldAPIContract;
    TenfoldHost?: {
      emit: (type: HostMilestoneType, payload: Record<string, unknown>) => HostMilestoneEvent;
      subscribe: (listener: (evt: HostMilestoneEvent) => void) => () => void;
      getHistory: () => HostMilestoneEvent[];
    };
  }
}
