import type {
  BattleCombatant,
  BattleState,
  EncounterKind,
  FiguraBlueprint,
  GradeLevel,
  RailOp,
  RailToken,
  SnapBlock,
  SquadFigura,
} from '../../contracts/tenfold.types.ts';
import { FIGURA_BY_ID } from '../../data/zone1.manifest.ts';
import { AdaptiveBlockDealer } from '../dealer/AdaptiveDealer.ts';
import {
  getGradeProfile,
  normalizeGradeLevel,
  scaleEnemyStatsForGrade,
  scalePlayerHpForGrade,
} from '../progression/GradeDifficulty.ts';
import {
  evaluateRail,
  fuseTenInHand,
  fuseTenOnRail,
  splitBlockValue,
} from '../rail/RailEvaluator.ts';
import {
  createBalanceLatch,
  submitBalanceLatchAnswer,
  tickBalanceLatch,
} from './BalanceLatch.ts';

let splitBlockCounter = 1;

export interface CreateBattleStateOptions {
  zoneId: string;
  encounterId: string;
  encounterKind: EncounterKind;
  playerSquadMember: SquadFigura;
  enemyBlueprints: FiguraBlueprint[];
  cozyMode?: boolean;
  gradeLevel?: GradeLevel;
  dealer: AdaptiveBlockDealer;
  hasTenMagnet?: boolean;
  arrayUnlocked?: boolean;
  enemyPositions?: Array<{ col: number; lane: number }>;
  lanes?: number;
  rng?: () => number;
}

export interface FireEquationOptions {
  compassBonusMs?: number;
  zoneNumber?: number;
  hasTenMagnet?: boolean;
  origamiFolderPerk?: boolean;
  tangramGeometerPerk?: boolean;
  base10EngineerPerk?: boolean;
  rng?: () => number;
}

export interface LatchResolutionOptions {
  hasTenMagnet?: boolean;
  origamiFolderPerk?: boolean;
  reboundBonus?: number;
  rng?: () => number;
}

export function getActiveEnemy(state: BattleState): BattleCombatant | null {
  const current = state.enemies[state.activeEnemyIndex];
  if (current && current.stability > 0) return current;
  return state.enemies.find((enemy) => enemy.stability > 0) ?? null;
}

export function getTacticalGap(state: BattleState): number {
  const target = getActiveEnemy(state);
  if (!target) return 1;
  return Math.max(1, Math.abs(target.col - state.player.col));
}

function appendLog(log: string[], ...entries: string[]): string[] {
  const next = [...log, ...entries];
  return next.length > 30 ? next.slice(next.length - 30) : next;
}

function recomputeEvaluation(state: BattleState): BattleState {
  const target = getActiveEnemy(state);
  const gap = target ? Math.max(1, Math.abs(target.col - state.player.col)) : 1;
  const profile = getGradeProfile(state.gradeLevel);
  const evalResult = evaluateRail(
    state.rail,
    gap,
    target?.stability ?? 0,
    target?.armor ?? 0,
    target?.captureMode ?? 'exact_zero',
    state.abacusMultiplier,
    target?.isWild ?? true,
    profile.exactMultipleOfTen
  );
  return {
    ...state,
    lastEvaluation: evalResult,
  };
}

function calculateStampReward(
  encounterKind: EncounterKind,
  enemyCount: number,
  exactCaptureBonus: boolean,
  gradeLevel: GradeLevel = 1
): number {
  const profile = getGradeProfile(gradeLevel);
  const base =
    encounterKind === 'boss'
      ? 40
      : encounterKind === 'apprentice'
        ? 24
        : 16;
  const total = Math.round((base + Math.max(0, enemyCount - 1) * 6) * profile.stampMultiplier);
  return exactCaptureBonus ? Math.round(total * 1.25) : total;
}

function isFoilEligible(
  equationsFired: number,
  splitCount: number,
  backspaceCount: number,
  origamiFolderPerk?: boolean
): boolean {
  const maxSplits = origamiFolderPerk ? 1 : 0;
  return equationsFired === 1 && splitCount <= maxSplits && backspaceCount === 0;
}

function firstAliveEnemyIndex(enemies: BattleCombatant[]): number {
  return enemies.findIndex((e) => e.stability > 0);
}

export function createBattleState(options: CreateBattleStateOptions): BattleState {
  const {
    zoneId,
    encounterId,
    encounterKind,
    playerSquadMember,
    enemyBlueprints,
    dealer,
  } = options;

  const gradeLevel = normalizeGradeLevel(options.gradeLevel ?? 1);
  const gradeProfile = getGradeProfile(gradeLevel);
  const lanes = options.lanes ?? (enemyBlueprints.length > 1 ? 2 : 1);
  const playerBp = FIGURA_BY_ID[playerSquadMember.blueprintId];
  const scaledPlayerHp = scalePlayerHpForGrade(
    playerSquadMember.hp,
    playerSquadMember.maxHp,
    gradeLevel
  );

  const player: BattleCombatant = {
    id: playerSquadMember.instanceId,
    blueprintId: playerSquadMember.blueprintId,
    name: playerSquadMember.name,
    family: playerSquadMember.family,
    assetId: playerBp?.assetId ?? playerSquadMember.blueprintId,
    col: 1,
    lane: 0,
    hp: scaledPlayerHp.hp,
    maxHp: scaledPlayerHp.maxHp,
    stability: scaledPlayerHp.hp,
    maxStability: scaledPlayerHp.maxHp,
    armor: playerSquadMember.armor,
    captureMode: playerBp?.captureMode ?? 'exact_zero',
    isBoss: false,
    isWild: false,
    facing: 1,
  };

  const enemies: BattleCombatant[] = enemyBlueprints.map((bp, idx) => {
    const pos = options.enemyPositions?.[idx];
    const col = pos ? Math.max(2, Math.min(10, pos.col)) : Math.min(9, 6 + idx * 2);
    const lane = pos ? Math.max(0, Math.min(3, pos.lane)) : idx % lanes;
    const isBoss = encounterKind === 'boss';
    const isWild =
      encounterKind === 'wild' ||
      (encounterKind === 'draft_node' && bp.id !== 'decastag');
    const scaled = scaleEnemyStatsForGrade(bp, gradeLevel, isBoss);

    return {
      id: `enemy-${bp.id}-${idx + 1}`,
      blueprintId: bp.id,
      name: bp.name,
      family: bp.family,
      assetId: bp.assetId,
      col,
      lane,
      hp: scaled.hp,
      maxHp: scaled.hp,
      stability: scaled.stability,
      maxStability: scaled.stability,
      armor: scaled.armor,
      captureMode: bp.captureMode,
      isBoss,
      isWild,
      facing: -1,
    };
  });

  const leadEnemy = enemies[0];
  const initialGap = leadEnemy ? Math.max(1, Math.abs(leadEnemy.col - player.col)) : 5;
  const hand = dealer.dealHand({
    gap: initialGap,
    targetStability: leadEnemy?.stability ?? 5,
    captureMode: leadEnemy?.captureMode ?? 'exact_zero',
    gradeLevel,
    hasTenMagnet: options.hasTenMagnet,
    rng: options.rng,
  });

  const arrayUnlocked =
    options.arrayUnlocked !== undefined ? Boolean(options.arrayUnlocked) : gradeProfile.arrayUnlocked;

  const initialState: BattleState = {
    zoneId,
    encounterId,
    encounterKind,
    lanes,
    turn: 1,
    phase: 'player_input',
    player,
    enemies,
    activeEnemyIndex: 0,
    hand,
    rail: [],
    splitPendingBlockId: null,
    abacusMultiplier: 1,
    tenCharge: 0,
    arrayUnlocked,
    splitCountThisEncounter: 0,
    backspaceCountThisEncounter: 0,
    equationsFired: 0,
    cozyMode: Boolean(options.cozyMode),
    gradeLevel,
    latch: null,
    lastEvaluation: evaluateRail(
      [],
      initialGap,
      leadEnemy?.stability ?? 0,
      leadEnemy?.armor ?? 0,
      leadEnemy?.captureMode ?? 'exact_zero',
      1,
      leadEnemy?.isWild ?? true,
      gradeProfile.exactMultipleOfTen
    ),
    combatLog: [
      `[${gradeProfile.label}] Encounter engaged: ${enemies.map((e) => e.name).join(' & ')} on the 1-10 Ruler!`,
    ],
    rewardStamps: 0,
    capturedBlueprintId: null,
    capturedFoil: false,
  };

  return initialState;
}

export function selectEnemyTarget(state: BattleState, index: number): BattleState {
  if (index < 0 || index >= state.enemies.length) return state;
  if (state.enemies[index].stability <= 0) return state;
  return recomputeEvaluation({
    ...state,
    activeEnemyIndex: index,
  });
}

export function addBlockFromHandToRail(state: BattleState, blockId: string): BattleState {
  if (state.phase !== 'player_input') return state;
  const idx = state.hand.findIndex((b) => b.id === blockId);
  if (idx === -1) return state;

  const block = state.hand[idx];
  const nextHand = [...state.hand.slice(0, idx), ...state.hand.slice(idx + 1)];
  const nextRail: RailToken[] = [...state.rail];

  // Auto-insert '+' when snapping a block directly after another block
  if (nextRail.length > 0 && nextRail[nextRail.length - 1].kind === 'block') {
    nextRail.push({ kind: 'op', op: '+' });
  }
  nextRail.push({ kind: 'block', block });

  return recomputeEvaluation({
    ...state,
    hand: nextHand,
    rail: nextRail,
    splitPendingBlockId: null,
  });
}

export function addDigitToRail(state: BattleState, digit: number): BattleState {
  if (state.phase !== 'player_input') return state;

  // Split mode intercepts digit input to split the pending block cleanly
  if (state.splitPendingBlockId) {
    const idx = state.hand.findIndex((b) => b.id === state.splitPendingBlockId);
    if (idx === -1) {
      return { ...state, splitPendingBlockId: null };
    }
    const targetBlock = state.hand[idx];
    if (!Number.isInteger(digit) || digit < 1 || digit >= targetBlock.value) {
      return {
        ...state,
        combatLog: appendLog(
          state.combatLog,
          `Choose a split part from 1 to ${targetBlock.value - 1} for [${targetBlock.value}].`
        ),
      };
    }

    const [leftVal, rightVal] = splitBlockValue(targetBlock.value, digit);
    const leftBlock: SnapBlock = {
      id: `split-${splitBlockCounter++}`,
      value: leftVal,
      splitFrom: targetBlock.value,
    };
    const rightBlock: SnapBlock = {
      id: `split-${splitBlockCounter++}`,
      value: rightVal,
      splitFrom: targetBlock.value,
    };

    const nextHand = [
      ...state.hand.slice(0, idx),
      leftBlock,
      rightBlock,
      ...state.hand.slice(idx + 1),
    ];

    return {
      ...state,
      hand: nextHand,
      splitPendingBlockId: null,
      splitCountThisEncounter: state.splitCountThisEncounter + 1,
      combatLog: appendLog(
        state.combatLog,
        `Split [${targetBlock.value}] into [${leftVal}] + [${rightVal}]!`
      ),
    };
  }

  // Normal mode: snap matching block value from hand onto the rail (0 maps to Ten-Rod 10 if present)
  const targetVal = digit === 0 ? 10 : digit;
  const matching = state.hand.find((b) => b.value === targetVal);
  if (!matching) return state;

  return addBlockFromHandToRail(state, matching.id);
}

export function pushOperator(state: BattleState, op: RailOp): BattleState {
  if (state.phase !== 'player_input') return state;
  if (op === 'x' && !state.arrayUnlocked) {
    return {
      ...state,
      combatLog: appendLog(state.combatLog, 'Array [×] operator unlocks at Grade 2+ / Grade 3 on the Grade Slider!'),
    };
  }
  if (state.rail.length === 0) return state;

  const nextRail: RailToken[] = [...state.rail];
  if (nextRail[nextRail.length - 1].kind === 'op') {
    nextRail[nextRail.length - 1] = { kind: 'op', op };
  } else {
    nextRail.push({ kind: 'op', op });
  }

  return recomputeEvaluation({
    ...state,
    rail: nextRail,
    splitPendingBlockId: null,
  });
}

export function beginSplitMode(state: BattleState, blockId?: string): BattleState {
  if (state.phase !== 'player_input') return state;

  let chosen: SnapBlock | undefined;
  if (blockId) {
    chosen = state.hand.find((b) => b.id === blockId && b.value >= 2);
  } else {
    // Pick the largest splittable block in hand
    for (const block of state.hand) {
      if (block.value >= 2 && (!chosen || block.value > chosen.value)) {
        chosen = block;
      }
    }
  }

  if (!chosen) return state;

  return {
    ...state,
    splitPendingBlockId: chosen.id,
    combatLog: appendLog(
      state.combatLog,
      `Split mode active on [${chosen.value}] — enter 1..${chosen.value - 1}.`
    ),
  };
}

export function cancelSplitMode(state: BattleState): BattleState {
  if (!state.splitPendingBlockId) return state;
  return {
    ...state,
    splitPendingBlockId: null,
  };
}

export function undoLastRailToken(state: BattleState): BattleState {
  if (state.phase !== 'player_input' || state.rail.length === 0) return state;

  const nextRail = state.rail.slice(0, -1);
  const removed = state.rail[state.rail.length - 1];
  const nextHand =
    removed.kind === 'block' ? [...state.hand, removed.block] : state.hand;

  return recomputeEvaluation({
    ...state,
    hand: nextHand,
    rail: nextRail,
    backspaceCountThisEncounter: state.backspaceCountThisEncounter + 1,
  });
}

export function clearRail(state: BattleState): BattleState {
  if (state.phase !== 'player_input') return state;
  if (state.rail.length === 0 && !state.splitPendingBlockId) return state;

  const returnedBlocks: SnapBlock[] = [];
  for (const token of state.rail) {
    if (token.kind === 'block') returnedBlocks.push(token.block);
  }

  return recomputeEvaluation({
    ...state,
    hand: [...state.hand, ...returnedBlocks],
    rail: [],
    splitPendingBlockId: null,
    backspaceCountThisEncounter:
      state.rail.length > 0
        ? state.backspaceCountThisEncounter + 1
        : state.backspaceCountThisEncounter,
  });
}

export function fuseTenRod(state: BattleState): BattleState {
  if (state.phase !== 'player_input') return state;

  const handFuse = fuseTenInHand(state.hand);
  if (handFuse.fused && handFuse.consumedPair) {
    const [a, b] = handFuse.consumedPair;
    return recomputeEvaluation({
      ...state,
      hand: handFuse.hand,
      tenCharge: state.tenCharge + 1,
      abacusMultiplier: state.abacusMultiplier + 1,
      splitPendingBlockId: null,
      combatLog: appendLog(
        state.combatLog,
        `Ten-Forge Weld! [${a.value}] + [${b.value}] fused into golden [10] Rod! (Abacus x${state.abacusMultiplier + 1})`
      ),
    });
  }

  const railFuse = fuseTenOnRail(state.rail);
  if (railFuse.fused) {
    return recomputeEvaluation({
      ...state,
      rail: railFuse.rail,
      tenCharge: state.tenCharge + 1,
      abacusMultiplier: state.abacusMultiplier + 1,
      splitPendingBlockId: null,
      combatLog: appendLog(
        state.combatLog,
        `Ten-Forge Rail Weld! Forged golden [10] Rod on rail! (Abacus x${state.abacusMultiplier + 1})`
      ),
    });
  }

  return state;
}

export function setCozyMode(state: BattleState, cozyMode: boolean): BattleState {
  const nextLatch =
    state.latch && !state.latch.resolved
      ? { ...state.latch, cozyPaused: cozyMode }
      : state.latch;

  return {
    ...state,
    cozyMode,
    latch: nextLatch,
  };
}

export function setBattleGradeLevel(state: BattleState, rawGrade: number): BattleState {
  const gradeLevel = normalizeGradeLevel(rawGrade);
  const profile = getGradeProfile(gradeLevel);
  const nextEnemies = state.enemies.map((enemy) => {
    if (enemy.stability <= 0) return { ...enemy };
    const bp = FIGURA_BY_ID[enemy.blueprintId];
    if (!bp) return { ...enemy };
    const scaled = scaleEnemyStatsForGrade(bp, gradeLevel, enemy.isBoss);
    const ratio = enemy.maxStability > 0 ? enemy.stability / enemy.maxStability : 1;
    const nextStab = Math.max(1, Math.min(scaled.stability, Math.round(scaled.stability * ratio)));
    return {
      ...enemy,
      maxStability: scaled.stability,
      stability: nextStab,
      maxHp: scaled.hp,
      hp: Math.max(1, Math.min(scaled.hp, Math.round(scaled.hp * ratio))),
      armor: scaled.armor,
    };
  });

  const playerBp = FIGURA_BY_ID[state.player.blueprintId];
  const basePlayerMax = playerBp?.baseHp ?? 15;
  const playerRatio = state.player.maxHp > 0 ? state.player.hp / state.player.maxHp : 1;
  const scaledPlayer = scalePlayerHpForGrade(
    Math.round(basePlayerMax * playerRatio),
    basePlayerMax,
    gradeLevel
  );

  return recomputeEvaluation({
    ...state,
    gradeLevel,
    arrayUnlocked: profile.arrayUnlocked,
    player: {
      ...state.player,
      hp: scaledPlayer.hp,
      maxHp: scaledPlayer.maxHp,
      stability: scaledPlayer.hp,
      maxStability: scaledPlayer.maxHp,
    },
    enemies: nextEnemies,
    combatLog: appendLog(
      state.combatLog,
      `Grade Slider set to ${profile.label} (${profile.arrayUnlocked ? '[× ARRAY] ACTIVE' : profile.mathFocus}).`
    ),
  });
}

export function useTapePatch(state: BattleState): BattleState {
  if (state.phase === 'defeat' || state.phase === 'victory' || state.phase === 'captured') {
    return state;
  }
  const healedHp = Math.min(state.player.maxHp, state.player.hp + 8);
  const delta = healedHp - state.player.hp;
  return {
    ...state,
    player: {
      ...state.player,
      hp: healedHp,
      stability: healedHp,
    },
    combatLog: appendLog(
      state.combatLog,
      `Field Tape-Patch mended ${state.player.name} for +${delta} HP (${healedHp}/${state.player.maxHp}).`
    ),
  };
}

export function fireEquation(
  state: BattleState,
  dealer: AdaptiveBlockDealer,
  opts?: FireEquationOptions
): BattleState {
  if (state.phase !== 'player_input') return state;

  const targetIdx =
    state.enemies[state.activeEnemyIndex]?.stability > 0
      ? state.activeEnemyIndex
      : firstAliveEnemyIndex(state.enemies);
  if (targetIdx === -1) return state;

  const target = state.enemies[targetIdx];
  const gap = Math.max(1, Math.abs(target.col - state.player.col));
  const gradeProfile = getGradeProfile(state.gradeLevel);
  const evaluation = evaluateRail(
    state.rail,
    gap,
    target.stability,
    target.armor,
    target.captureMode,
    state.abacusMultiplier,
    target.isWild,
    gradeProfile.exactMultipleOfTen
  );

  if (!evaluation.valid || evaluation.result === null || evaluation.result <= 0) {
    return {
      ...state,
      lastEvaluation: evaluation,
      combatLog: appendLog(
        state.combatLog,
        `Rail misfire: ${evaluation.errorReason ?? 'Result must be greater than 0'}.`
      ),
    };
  }

  const nextEquationsFired = state.equationsFired + 1;
  let nextTenCharge = state.tenCharge;
  let nextAbacusMultiplier = state.abacusMultiplier;
  if (evaluation.hasTenForge) {
    nextTenCharge += opts?.base10EngineerPerk ? 2 : 1;
    nextAbacusMultiplier += 1;
  }

  const nextEnemies = state.enemies.map((e) => ({ ...e }));
  const nextTarget = nextEnemies[targetIdx];
  let nextLog = appendLog(state.combatLog, `Fired ${evaluation.displayFlap}`);

  let capturedBlueprintId = state.capturedBlueprintId;
  let capturedFoil = state.capturedFoil;
  let exactCaptureAchieved = false;

  // Path A: Wild Exact-Ten Fold-Capture (Exact 10 on G1-G1+, Exact 10/20/30 on G2-G3)
  if (
    nextTarget.isWild &&
    nextTarget.captureMode === 'exact_ten' &&
    evaluation.willExactTenCapture
  ) {
    nextTarget.stability = 0;
    nextTarget.hp = 0;
    exactCaptureAchieved = true;
    capturedBlueprintId = nextTarget.blueprintId;
    capturedFoil = isFoilEligible(
      nextEquationsFired,
      state.splitCountThisEncounter,
      state.backspaceCountThisEncounter,
      opts?.origamiFolderPerk
    );
    nextLog = appendLog(
      nextLog,
      `EXACT TEN FOLD-CAPTURE! ${nextTarget.name} folded cleanly${capturedFoil ? ' [FOIL STAMP!]' : ''}!`
    );
  } else {
    // Path B: Damage + Knockback / Cliff Slam / Domino Collision + Exact-Zero / Mercy Remainder
    let damage =
      evaluation.damagePreview +
      (evaluation.isBullseye && opts?.tangramGeometerPerk ? 1 : 0);

    if (evaluation.overshoot > 0) {
      const overshoot = evaluation.overshoot;
      const desiredCol = nextTarget.col + overshoot;
      const cappedCol = Math.min(10, desiredCol);

      // Check for another alive enemy on the same lane behind the target
      const blockers = nextEnemies
        .map((enemy, idx) => ({ enemy, idx }))
        .filter(
          ({ enemy, idx }) =>
            idx !== targetIdx &&
            enemy.stability > 0 &&
            enemy.lane === nextTarget.lane &&
            enemy.col > nextTarget.col &&
            enemy.col <= cappedCol
        )
        .sort((a, b) => a.enemy.col - b.enemy.col);

      if (blockers.length > 0) {
        const blocker = blockers[0].enemy;
        nextTarget.col = Math.max(nextTarget.col, blocker.col - 1);
        const dominoBonus = 2;
        if (blocker.isWild) {
          if (dominoBonus > blocker.stability) {
            blocker.stability = 1;
          } else {
            blocker.stability -= dominoBonus;
            if (blocker.stability === 0) blocker.hp = 0;
          }
        } else {
          blocker.stability = Math.max(0, blocker.stability - dominoBonus);
          blocker.hp = Math.max(0, blocker.hp - dominoBonus);
          if (blocker.stability === 0) blocker.hp = 0;
        }
        nextLog = appendLog(
          nextLog,
          `Domino chain collision! ${nextTarget.name} slammed into ${blocker.name} for +2 collision damage!`
        );
      } else {
        const pushDist = Math.min(overshoot, 10 - nextTarget.col);
        nextTarget.col += pushDist;
        if (desiredCol >= 10) {
          damage += 2;
          nextLog = appendLog(
            nextLog,
            `Cardboard cliff slam at Col 10! +2 cliff slam bonus!`
          );
        } else if (pushDist > 0) {
          nextLog = appendLog(
            nextLog,
            `${nextTarget.name} knocked back +${pushDist} to Col ${nextTarget.col}!`
          );
        }
      }
    }

    if (nextTarget.isWild) {
      if (damage === nextTarget.stability) {
        nextTarget.stability = 0;
        nextTarget.hp = 0;
        exactCaptureAchieved = true;
        capturedBlueprintId = nextTarget.blueprintId;
        capturedFoil = isFoilEligible(
          nextEquationsFired,
          state.splitCountThisEncounter,
          state.backspaceCountThisEncounter,
          opts?.origamiFolderPerk
        );
        nextLog = appendLog(
          nextLog,
          `EXACT ZERO FOLD-CAPTURE! ${nextTarget.name} folded cleanly${capturedFoil ? ' [FOIL STAMP!]' : ''}!`
        );
      } else if (damage > nextTarget.stability) {
        // Mercy Remainder Rule: never destroy a wild construct on overshoot
        nextTarget.stability = 1;
        nextTarget.hp = Math.max(1, nextTarget.hp - damage);
        nextLog = appendLog(
          nextLog,
          `1-Unit Remainder — tap [1] to fold cleanly!`
        );
      } else {
        nextTarget.stability -= damage;
        nextTarget.hp = Math.max(1, nextTarget.hp - damage);
        nextLog = appendLog(
          nextLog,
          `${nextTarget.name} took ${damage} force (Stability ${nextTarget.stability}/${nextTarget.maxStability}).`
        );
      }
    } else {
      nextTarget.stability = Math.max(0, nextTarget.stability - damage);
      nextTarget.hp = Math.max(0, nextTarget.hp - damage);
      if (nextTarget.stability === 0) {
        nextTarget.hp = 0;
      }
      nextLog = appendLog(
        nextLog,
        `${nextTarget.name} took ${damage} force (Stability ${nextTarget.stability}/${nextTarget.maxStability}).`
      );
    }
  }

  // Check encounter resolution
  const nextAliveIdx = firstAliveEnemyIndex(nextEnemies);
  if (nextAliveIdx === -1) {
    const rewardStamps = calculateStampReward(
      state.encounterKind,
      nextEnemies.length,
      exactCaptureAchieved,
      state.gradeLevel
    );
    const nextPhase = capturedBlueprintId ? 'captured' : 'victory';
    return {
      ...state,
      enemies: nextEnemies,
      rail: [],
      splitPendingBlockId: null,
      tenCharge: nextTenCharge,
      abacusMultiplier: nextAbacusMultiplier,
      equationsFired: nextEquationsFired,
      lastEvaluation: evaluation,
      phase: nextPhase,
      latch: null,
      rewardStamps,
      capturedBlueprintId,
      capturedFoil,
      combatLog: appendLog(
        nextLog,
        `Encounter complete! Earned +${rewardStamps} Folio Stamps${exactCaptureAchieved ? ' (+25% Exact-Zero Bonus)' : ''}.`
      ),
    };
  }

  // Surviving enemy telegraphs counter-strike -> transition to Balance-Latch phase
  const attacker = nextEnemies[nextAliveIdx];
  const attackerBp = FIGURA_BY_ID[attacker.blueprintId];
  const scaledAttacker = attackerBp
    ? scaleEnemyStatsForGrade(attackerBp, state.gradeLevel, attacker.isBoss)
    : { incomingDamage: Math.max(2, 2 + gradeProfile.enemyDamageBonus) };
  const incomingDamage = scaledAttacker.incomingDamage;
  const latch = createBalanceLatch({
    incomingDamage,
    gradeLevel: state.gradeLevel,
    cozyMode: state.cozyMode,
    compassBonusMs: opts?.compassBonusMs ?? 0,
    targetFacts: dealer.getQueuedFacts(),
    rng: opts?.rng,
  });

  return {
    ...state,
    enemies: nextEnemies,
    activeEnemyIndex: nextAliveIdx,
    rail: [],
    splitPendingBlockId: null,
    tenCharge: nextTenCharge,
    abacusMultiplier: nextAbacusMultiplier,
    equationsFired: nextEquationsFired,
    lastEvaluation: evaluation,
    phase: 'balance_latch',
    latch,
    capturedBlueprintId,
    capturedFoil,
    combatLog: appendLog(
      nextLog,
      `${attacker.name} telegraphs ${incomingDamage} DMG — Balance-Latch: ${latch.promptLabel}!`
    ),
  };
}

function resolveLatchOutcome(
  state: BattleState,
  resolvedLatch: NonNullable<BattleState['latch']>,
  negated: boolean,
  reboundDamage: number,
  dealer: AdaptiveBlockDealer,
  opts?: LatchResolutionOptions
): BattleState {
  const nextEnemies = state.enemies.map((e) => ({ ...e }));
  const targetIdx =
    nextEnemies[state.activeEnemyIndex]?.stability > 0
      ? state.activeEnemyIndex
      : firstAliveEnemyIndex(nextEnemies);

  let nextLog = state.combatLog;
  let capturedBlueprintId = state.capturedBlueprintId;
  let capturedFoil = state.capturedFoil;
  let exactCaptureAchieved = false;

  if (negated) {
    const totalRebound = reboundDamage + (opts?.reboundBonus ?? 0);
    nextLog = appendLog(
      nextLog,
      `BALANCE-LATCH PARRY! Negated strike and rebounded ${totalRebound} damage!`
    );

    if (targetIdx !== -1 && totalRebound > 0) {
      const target = nextEnemies[targetIdx];
      if (target.isWild) {
        if (totalRebound === target.stability) {
          target.stability = 0;
          target.hp = 0;
          exactCaptureAchieved = true;
          capturedBlueprintId = target.blueprintId;
          capturedFoil = isFoilEligible(
            state.equationsFired,
            state.splitCountThisEncounter,
            state.backspaceCountThisEncounter,
            opts?.origamiFolderPerk
          );
          nextLog = appendLog(
            nextLog,
            `EXACT ZERO REBOUND CAPTURE! ${target.name} folded cleanly!`
          );
        } else if (totalRebound > target.stability) {
          target.stability = 1;
          nextLog = appendLog(
            nextLog,
            `1-Unit Remainder — tap [1] to fold cleanly!`
          );
        } else {
          target.stability -= totalRebound;
          target.hp = Math.max(1, target.hp - totalRebound);
        }
      } else {
        target.stability = Math.max(0, target.stability - totalRebound);
        target.hp = Math.max(0, target.hp - totalRebound);
        if (target.stability === 0) target.hp = 0;
      }
    }

    const aliveIdx = firstAliveEnemyIndex(nextEnemies);
    if (aliveIdx === -1) {
      const rewardStamps = calculateStampReward(
        state.encounterKind,
        nextEnemies.length,
        exactCaptureAchieved,
        state.gradeLevel
      );
      return {
        ...state,
        enemies: nextEnemies,
        phase: capturedBlueprintId ? 'captured' : 'victory',
        latch: null,
        rewardStamps,
        capturedBlueprintId,
        capturedFoil,
        combatLog: appendLog(
          nextLog,
          `Encounter complete! Earned +${rewardStamps} Folio Stamps.`
        ),
      };
    }

    const nextTarget = nextEnemies[aliveIdx];
    const nextGap = Math.max(1, Math.abs(nextTarget.col - state.player.col));
    const freshHand = dealer.dealHand({
      gap: nextGap,
      targetStability: nextTarget.stability,
      captureMode: nextTarget.captureMode,
      gradeLevel: state.gradeLevel,
      hasTenMagnet: opts?.hasTenMagnet,
      rng: opts?.rng,
    });

    return recomputeEvaluation({
      ...state,
      turn: state.turn + 1,
      enemies: nextEnemies,
      activeEnemyIndex: aliveIdx,
      hand: freshHand,
      rail: [],
      splitPendingBlockId: null,
      phase: 'player_input',
      latch: null,
      capturedBlueprintId,
      capturedFoil,
      combatLog: nextLog,
    });
  }

  // Latch failed or timed out -> player takes incoming damage reduced by armor (min 1)
  const actualDamage = Math.max(1, resolvedLatch.incomingDamage - state.player.armor);
  const nextHp = Math.max(0, state.player.hp - actualDamage);
  const nextPlayer: BattleCombatant = {
    ...state.player,
    hp: nextHp,
    stability: nextHp,
  };

  nextLog = appendLog(
    nextLog,
    `Balance-Latch missed! ${state.player.name} took ${actualDamage} DMG (${nextHp}/${state.player.maxHp} HP).`
  );

  if (nextHp <= 0) {
    return {
      ...state,
      player: nextPlayer,
      phase: 'defeat',
      latch: resolvedLatch,
      combatLog: appendLog(
        nextLog,
        `${state.player.name} creased flat! Return to the Origami Press for a free re-crease.`
      ),
    };
  }

  const aliveIdx = firstAliveEnemyIndex(nextEnemies);
  const nextTarget = nextEnemies[aliveIdx !== -1 ? aliveIdx : 0];
  const nextGap = Math.max(1, Math.abs(nextTarget.col - nextPlayer.col));
  const freshHand = dealer.dealHand({
    gap: nextGap,
    targetStability: nextTarget.stability,
    captureMode: nextTarget.captureMode,
    gradeLevel: state.gradeLevel,
    hasTenMagnet: opts?.hasTenMagnet,
    rng: opts?.rng,
  });

  return recomputeEvaluation({
    ...state,
    turn: state.turn + 1,
    player: nextPlayer,
    activeEnemyIndex: aliveIdx !== -1 ? aliveIdx : state.activeEnemyIndex,
    hand: freshHand,
    rail: [],
    splitPendingBlockId: null,
    phase: 'player_input',
    latch: null,
    combatLog: nextLog,
  });
}

export function submitLatchDigit(
  state: BattleState,
  digit: number,
  dealer: AdaptiveBlockDealer,
  opts?: LatchResolutionOptions
): BattleState {
  if (state.phase !== 'balance_latch' || !state.latch) return state;
  const result = submitBalanceLatchAnswer(state.latch, digit);
  return resolveLatchOutcome(
    state,
    result.latch,
    result.negated,
    result.reboundDamage,
    dealer,
    opts
  );
}

export function tickLatch(
  state: BattleState,
  dtMs: number,
  dealer: AdaptiveBlockDealer,
  opts?: LatchResolutionOptions
): BattleState {
  if (state.phase !== 'balance_latch' || !state.latch) return state;
  const nextLatch = tickBalanceLatch(state.latch, dtMs);
  if (nextLatch.resolved && !nextLatch.success) {
    return resolveLatchOutcome(state, nextLatch, false, 0, dealer, opts);
  }
  return {
    ...state,
    latch: nextLatch,
  };
}
