import { describe, expect, it } from 'vitest';
import type { RailToken, SnapBlock } from '../../src/contracts/tenfold.types.ts';
import { FIGURA_BY_ID } from '../../src/data/zone1.manifest.ts';
import {
  BASE_LATCH_DURATION_MS,
  createBalanceLatch,
  submitBalanceLatchAnswer,
  tickBalanceLatch,
} from '../../src/engine/combat/BalanceLatch.ts';
import {
  addBlockFromHandToRail,
  addDigitToRail,
  beginSplitMode,
  cancelSplitMode,
  clearRail,
  createBattleState,
  fireEquation,
  fuseTenRod,
  pushOperator,
  selectEnemyTarget,
  setBattleGradeLevel,
  setCozyMode,
  submitLatchDigit,
  tickLatch,
  undoLastRailToken,
  useTapePatch,
} from '../../src/engine/combat/BattleEngine.ts';
import {
  getBridgePuzzleForGrade,
  getGradeProfile,
  normalizeGradeLevel,
  scaleEnemyStatsForGrade,
} from '../../src/engine/progression/GradeDifficulty.ts';
import {
  AdaptiveBlockDealer,
  canReachTargetWithAddSubSplit,
  extractFactBlockCandidates,
} from '../../src/engine/dealer/AdaptiveDealer.ts';
import {
  buyGachaponItem,
  canFuseUnitMites,
  completeDraftNode,
  createDraftRun,
  createInitialOverworldState,
  createInitialSave,
  fuseUnitMitesToRodtower,
  healSquadAtOrigamiPress,
  recordBattleOutcome,
  unlockOverworldBridge,
} from '../../src/engine/progression/ProgressionEngine.ts';
import {
  canFuseTenInHand,
  evaluateRail,
  fuseTenInHand,
  fuseTenOnRail,
  splitBlockValue,
} from '../../src/engine/rail/RailEvaluator.ts';

function blk(value: number, id = `b-${value}`, isTenRod = false): SnapBlock {
  return { id, value, ...(isTenRod ? { isTenRod: true } : {}) };
}

function tokBlk(value: number, id?: string, isTenRod = false): RailToken {
  return { kind: 'block', block: blk(value, id ?? `b-${value}`, isTenRod) };
}

function tokOp(op: '+' | '-' | 'x'): RailToken {
  return { kind: 'op', op };
}

function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('RailEvaluator', () => {
  it('evaluates standard operator precedence (x before +/-) and left-to-right +/-', () => {
    const multExpr: RailToken[] = [
      tokBlk(2),
      tokOp('+'),
      tokBlk(3),
      tokOp('x'),
      tokBlk(4),
    ];
    const multEval = evaluateRail(multExpr, 14, 20, 0, 'exact_zero', 1);
    expect(multEval.valid).toBe(true);
    expect(multEval.result).toBe(14);
    expect(multEval.isBullseye).toBe(true);

    const subAddExpr: RailToken[] = [
      tokBlk(9),
      tokOp('-'),
      tokBlk(3),
      tokOp('+'),
      tokBlk(2),
    ];
    const subAddEval = evaluateRail(subAddExpr, 8, 20, 0, 'exact_zero', 1);
    expect(subAddEval.valid).toBe(true);
    expect(subAddEval.result).toBe(8);
  });

  it('rejects empty rail, trailing operator, leading operator, and negative results', () => {
    expect(evaluateRail([], 5, 5, 0, 'exact_zero', 1).valid).toBe(false);
    expect(
      evaluateRail([tokBlk(4), tokOp('+')], 5, 5, 0, 'exact_zero', 1).valid
    ).toBe(false);
    expect(
      evaluateRail([tokOp('+'), tokBlk(4)], 5, 5, 0, 'exact_zero', 1).valid
    ).toBe(false);
    const negEval = evaluateRail(
      [tokBlk(3), tokOp('-'), tokBlk(7)],
      5,
      5,
      0,
      'exact_zero',
      1
    );
    expect(negEval.valid).toBe(false);
    expect(negEval.result).toBeNull();
    expect(negEval.errorReason).toMatch(/negative/i);
  });

  it('formats crisp mechanical displayFlap strings for Bullseye, Ten-Forge, and Exact Zero', () => {
    const bullseye = evaluateRail(
      [tokBlk(3), tokOp('+'), tokBlk(2)],
      5,
      10,
      0,
      'exact_zero',
      1
    );
    expect(bullseye.displayFlap).toBe('03 + 02 = 05 -> BULLSEYE!');
    expect(bullseye.damagePreview).toBe(7); // 5 - 0 + 2 bullseye

    const tenForge = evaluateRail(
      [tokBlk(7), tokOp('+'), tokBlk(3)],
      6,
      15,
      0,
      'exact_zero',
      1
    );
    expect(tenForge.hasTenForge).toBe(true);
    expect(tenForge.tenForgeBonus).toBe(2);
    expect(tenForge.displayFlap).toBe('07 + 03 = 10 -> TEN-FORGE!');
    expect(tenForge.damagePreview).toBe(12); // 10 - 0 + 2 tenForge

    const exactZero = evaluateRail(
      [tokBlk(4), tokOp('+'), tokBlk(1)],
      6,
      5,
      0,
      'exact_zero',
      1
    );
    expect(exactZero.willExactZeroCapture).toBe(true);
    expect(exactZero.displayFlap).toBe('04 + 01 = 05 -> EXACT ZERO!');
  });

  it('computes armor reduction, abacus multiplier, min-1 damage, Exact-Ten, and Mercy Remainder', () => {
    // Armor exceeds result -> clamped to minimum 1
    const armored = evaluateRail([tokBlk(2)], 6, 8, 5, 'exact_zero', 1);
    expect(armored.damagePreview).toBe(1);

    // Abacus multiplier 3 adds +2 bonus
    const abacusEval = evaluateRail([tokBlk(4)], 7, 12, 1, 'exact_zero', 3);
    expect(abacusEval.damagePreview).toBe(5); // 4 - 1 + (3 - 1)

    // Ten-Rod triggers Ten-Forge even when subtracting
    const rodEval = evaluateRail(
      [tokBlk(10, 'rod-1', true), tokOp('-'), tokBlk(2)],
      5,
      20,
      0,
      'exact_zero',
      1
    );
    expect(rodEval.hasTenForge).toBe(true);
    expect(rodEval.result).toBe(8);
    expect(rodEval.damagePreview).toBe(10); // 8 + 2 tenForge

    // Subtraction 8 - 2 = 6 should NOT falsely trigger Ten-Forge
    const noTen = evaluateRail(
      [tokBlk(8), tokOp('-'), tokBlk(2)],
      5,
      20,
      0,
      'exact_zero',
      1
    );
    expect(noTen.hasTenForge).toBe(false);

    // Exact-Ten capture mode
    const exactTen = evaluateRail(
      [tokBlk(6), tokOp('+'), tokBlk(4)],
      7,
      10,
      2,
      'exact_ten',
      1
    );
    expect(exactTen.willExactTenCapture).toBe(true);
    expect(exactTen.willTriggerMercyRemainder).toBe(false);

    // Overshoot stability on wild triggers Mercy Remainder
    const mercy = evaluateRail(
      [tokBlk(7), tokOp('+'), tokBlk(2)],
      6,
      5,
      0,
      'exact_zero',
      1
    );
    expect(mercy.willTriggerMercyRemainder).toBe(true);
  });

  it('validates block splits and fuses Make-10 pairs in hand and on rail', () => {
    expect(splitBlockValue(7, 3)).toEqual([3, 4]);
    expect(splitBlockValue(9, 1)).toEqual([1, 8]);
    expect(() => splitBlockValue(5, 0)).toThrow();
    expect(() => splitBlockValue(5, 5)).toThrow();
    expect(() => splitBlockValue(1, 1)).toThrow();

    const hand = [blk(2, 'a'), blk(7, 'b'), blk(3, 'c'), blk(5, 'd')];
    expect(canFuseTenInHand(hand)).toBe(true);
    const fused = fuseTenInHand(hand);
    expect(fused.fused).toBe(true);
    expect(fused.rod?.value).toBe(10);
    expect(fused.rod?.isTenRod).toBe(true);
    expect(fused.hand.length).toBe(3);

    const railFused = fuseTenOnRail([tokBlk(6, 'r1'), tokOp('+'), tokBlk(4, 'r2')]);
    expect(railFused.fused).toBe(true);
    expect(railFused.rail).toHaveLength(1);
    expect(railFused.rod?.isTenRod).toBe(true);
  });
});

describe('AdaptiveBlockDealer', () => {
  it('always deals a mathematically solvable hand across 120 randomized battle setups', () => {
    const dealer = new AdaptiveBlockDealer();
    const rng = seededRng(2026);

    for (let i = 0; i < 120; i += 1) {
      const gap = 1 + (i % 9);
      const targetStability = 1 + ((i * 3) % 14);
      const captureMode = i % 3 === 0 ? 'exact_ten' : 'exact_zero';
      const hasTenMagnet = i % 4 === 0;
      const hand = dealer.dealHand({
        gap,
        targetStability,
        captureMode,
        hasTenMagnet,
        rng,
      });

      expect(hand).toHaveLength(5);
      const vals = hand.map((b) => b.value);
      for (const v of vals) {
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(9);
      }

      const solvable =
        canReachTargetWithAddSubSplit(vals, gap) ||
        canReachTargetWithAddSubSplit(vals, targetStability);
      expect(solvable).toBe(true);

      if (targetStability === 1) {
        expect(vals).toContain(1);
      }

      if (hasTenMagnet || captureMode === 'exact_ten') {
        let foundPair = false;
        for (let a = 0; a < vals.length; a += 1) {
          for (let b = a + 1; b < vals.length; b += 1) {
            if (vals[a] + vals[b] === 10) foundPair = true;
          }
        }
        expect(foundPair).toBe(true);
      }
    }
  });

  it('weights dealt hands toward queued TargetFacts including bridging-10 partner parts', () => {
    const dealer = new AdaptiveBlockDealer();
    const res = dealer.queueTargetFacts([
      { op: 'add', a: 8, b: 7, weight: 2 },
      { op: 'sub', a: 14, b: 6, weight: 1 },
    ]);
    expect(res).toEqual({ queued: 2, totalQueue: 2 });
    expect(dealer.getQueuedFacts()).toHaveLength(2);

    expect(extractFactBlockCandidates({ op: 'add', a: 8, b: 7 })).toEqual([8, 7, 2, 5]);
    expect(extractFactBlockCandidates({ op: 'sub', a: 14, b: 6 })).toEqual([6, 8, 4, 2]);

    const hand1 = dealer.dealHand({
      gap: 5,
      targetStability: 6,
      captureMode: 'exact_zero',
      rng: seededRng(42),
    });
    const vals1 = hand1.map((b) => b.value);
    expect(vals1.some((v) => [8, 7, 2, 5].includes(v))).toBe(true);

    dealer.clearQueue();
    expect(dealer.getQueuedFacts()).toHaveLength(0);
  });
});

describe('BalanceLatch', () => {
  it('defaults to Make-10 at Grade 1, respects compass bonus, and pauses in Cozy Mode', () => {
    const latch = createBalanceLatch({
      incomingDamage: 4,
      gradeLevel: 1,
      cozyMode: true,
      compassBonusMs: 2500,
      rng: seededRng(7),
    });
    const expectedDur = getGradeProfile(1).latchDurationMs + 2500;
    expect(latch.mode).toBe('make_10');
    expect(latch.durationMs).toBe(expectedDur);
    expect(latch.leftValue + latch.missingAnswer).toBe(10);
    expect(latch.cozyPaused).toBe(true);

    // Ticking while Cozy Mode is active does not decrement time
    const tickedCozy = tickBalanceLatch(latch, 5000);
    expect(tickedCozy.timeRemainingMs).toBe(expectedDur);
    expect(tickedCozy.resolved).toBe(false);
  });

  it('supports sub_to_10, make_20, and mul_array modes plus timeout and rebound resolution', () => {
    const subLatch = createBalanceLatch({
      incomingDamage: 3,
      gradeLevel: 2,
      mode: 'sub_to_10',
      cozyMode: false,
      rng: seededRng(11),
    });
    expect(subLatch.mode).toBe('sub_to_10');
    expect(subLatch.leftValue - subLatch.missingAnswer).toBe(10);

    const mulLatch = createBalanceLatch({
      incomingDamage: 4,
      zoneNumber: 4,
      cozyMode: false,
      targetFacts: [{ op: 'mul', a: 3, b: 4 }],
      rng: seededRng(13),
    });
    expect(mulLatch.mode).toBe('mul_array');
    expect(mulLatch.promptLabel).toBe('3 x _ = 12');
    expect(mulLatch.missingAnswer).toBe(4);

    // Parry success rebounds missingAnswer damage
    const parry = submitBalanceLatchAnswer(mulLatch, 4);
    expect(parry.negated).toBe(true);
    expect(parry.reboundDamage).toBe(4);
    expect(parry.latch.success).toBe(true);

    // Timeout resolves as failure
    const timedOut = tickBalanceLatch(subLatch, subLatch.durationMs + 100);
    expect(timedOut.resolved).toBe(true);
    expect(timedOut.success).toBe(false);
    expect(timedOut.timeRemainingMs).toBe(0);
  });
});

describe('BattleEngine', () => {
  it('supports auto-insert +, operator switching, split mode, undo/clear, and Ten-Rod fusion', () => {
    const save = createInitialSave(1000);
    const dealer = new AdaptiveBlockDealer();
    let state = createBattleState({
      zoneId: 'zone-1',
      encounterId: 'enc-1',
      encounterKind: 'wild',
      playerSquadMember: save.squad[0],
      enemyBlueprints: [FIGURA_BY_ID.unitmite],
      dealer,
      arrayUnlocked: false,
      rng: seededRng(99),
    });

    // Inject deterministic hand for clean rail manipulation test
    state = {
      ...state,
      hand: [blk(3, 'h1'), blk(2, 'h2'), blk(7, 'h3'), blk(8, 'h4'), blk(4, 'h5')],
    };

    // Fast keyboard 3 then 2 auto-inserts '+'
    state = addDigitToRail(state, 3);
    state = addDigitToRail(state, 2);
    expect(state.rail.map((t) => (t.kind === 'block' ? t.block.value : t.op))).toEqual([
      3,
      '+',
      2,
    ]);

    // Array 'x' is locked when arrayUnlocked === false
    state = pushOperator(state, 'x');
    expect(state.rail).toHaveLength(3);

    // Push operator '-' then replace with '+'
    state = pushOperator(state, '-');
    expect(state.rail[3]).toEqual({ kind: 'op', op: '-' });
    state = pushOperator(state, '+');
    expect(state.rail[3]).toEqual({ kind: 'op', op: '+' });

    // Undo and clear increment backspaceCountThisEncounter and return blocks to hand
    state = undoLastRailToken(state);
    expect(state.backspaceCountThisEncounter).toBe(1);
    state = clearRail(state);
    expect(state.rail).toHaveLength(0);
    expect(state.hand).toHaveLength(5);

    // Split [8] into [3] + [5]
    state = beginSplitMode(state, 'h4');
    expect(state.splitPendingBlockId).toBe('h4');
    state = cancelSplitMode(state);
    expect(state.splitPendingBlockId).toBeNull();

    state = beginSplitMode(state, 'h4');
    state = addDigitToRail(state, 3);
    expect(state.splitCountThisEncounter).toBe(1);
    expect(state.hand.map((b) => b.value)).toContain(5);

    // Fuse [3] + [7] = golden [10] Ten-Rod
    state = fuseTenRod(state);
    expect(state.tenCharge).toBe(1);
    expect(state.abacusMultiplier).toBe(2);
    expect(state.hand.some((b) => b.isTenRod && b.value === 10)).toBe(true);
  });

  it('enforces Exact-Zero Fold-Capture, Foil Stamp eligibility, and +25% Stamp bonus', () => {
    const save = createInitialSave(1000);
    const dealer = new AdaptiveBlockDealer();
    let state = createBattleState({
      zoneId: 'zone-1',
      encounterId: 'enc-exact-zero',
      encounterKind: 'wild',
      playerSquadMember: save.squad[0],
      enemyBlueprints: [FIGURA_BY_ID.unitmite], // stability 5, armor 0
      enemyPositions: [{ col: 7, lane: 0 }], // gap = 6
      dealer,
      rng: seededRng(12),
    });

    // Place 4 + 1 = 5 (exact match to stability 5, no bullseye, no split, no backspace)
    state = { ...state, hand: [blk(4, 'h1'), blk(1, 'h2'), blk(2, 'h3')] };
    state = addBlockFromHandToRail(state, 'h1');
    state = addBlockFromHandToRail(state, 'h2');

    const resolved = fireEquation(state, dealer, { rng: seededRng(12) });
    expect(resolved.phase).toBe('captured');
    expect(resolved.capturedBlueprintId).toBe('unitmite');
    expect(resolved.capturedFoil).toBe(true);
    expect(resolved.rewardStamps).toBe(20); // 16 * 1.25 = 20
  });

  it('enforces Exact-Ten Fold-Capture and Origami Folder Foil perk', () => {
    const save = createInitialSave(1000);
    const dealer = new AdaptiveBlockDealer();
    let state = createBattleState({
      zoneId: 'zone-1',
      encounterId: 'enc-exact-ten',
      encounterKind: 'wild',
      playerSquadMember: save.squad[0],
      enemyBlueprints: [FIGURA_BY_ID.fivebar], // captureMode: exact_ten
      dealer,
      rng: seededRng(33),
    });

    state = { ...state, hand: [blk(8, 'h1'), blk(7, 'h2')] };
    // Split 8 into 3 + 5 (1 split -> Foil only if origamiFolderPerk is true)
    state = beginSplitMode(state, 'h1');
    state = addDigitToRail(state, 3);
    state = addDigitToRail(state, 7);
    state = addDigitToRail(state, 3);

    const captured = fireEquation(state, dealer, {
      origamiFolderPerk: true,
      rng: seededRng(33),
    });
    expect(captured.phase).toBe('captured');
    expect(captured.capturedBlueprintId).toBe('fivebar');
    expect(captured.capturedFoil).toBe(true);
  });

  it('enforces Mercy Remainder Rule on wild overshoot and clean [1] fold on next turn', () => {
    const save = createInitialSave(1000);
    const dealer = new AdaptiveBlockDealer();
    let state = createBattleState({
      zoneId: 'zone-1',
      encounterId: 'enc-mercy',
      encounterKind: 'wild',
      playerSquadMember: save.squad[0],
      enemyBlueprints: [FIGURA_BY_ID.unitmite], // stability 5, armor 0
      enemyPositions: [{ col: 6, lane: 0 }], // gap 5
      dealer,
      rng: seededRng(55),
    });

    // Overshoot: 4 + 4 = 8 > stability 5 -> Mercy Remainder clamps stability to 1
    state = { ...state, hand: [blk(4, 'h1'), blk(4, 'h2')] };
    state = addBlockFromHandToRail(state, 'h1');
    state = addBlockFromHandToRail(state, 'h2');

    state = fireEquation(state, dealer, { rng: seededRng(55) });
    expect(state.phase).toBe('balance_latch');
    expect(state.enemies[0].stability).toBe(1);
    expect(state.combatLog.some((line) => line.includes('1-Unit Remainder'))).toBe(true);

    // Parry the latch with wrong digit to advance to player_input (so enemy stays at 1 stability)
    const wrongDigit = (state.latch!.missingAnswer % 9) + 1;
    state = submitLatchDigit(state, wrongDigit, dealer, { rng: seededRng(56) });
    expect(state.phase).toBe('player_input');
    expect(state.hand.some((b) => b.value === 1)).toBe(true);

    // Tap [1] to fold cleanly!
    state = addDigitToRail(state, 1);
    state = fireEquation(state, dealer, { rng: seededRng(57) });
    expect(state.phase).toBe('captured');
    expect(state.capturedFoil).toBe(false); // 2nd equation
  });

  it('applies Knockback cliff slam (+2 at Col 10) and Domino chain collision (+2 to behind enemy)', () => {
    const save = createInitialSave(1000);
    const dealer = new AdaptiveBlockDealer();

    // Case 1: Cliff slam at Col 10 against boss (no Mercy Remainder)
    let bossBattle = createBattleState({
      zoneId: 'zone-1',
      encounterId: 'enc-cliff',
      encounterKind: 'boss',
      playerSquadMember: save.squad[0],
      enemyBlueprints: [FIGURA_BY_ID.decastag], // stability 16, armor 4
      enemyPositions: [{ col: 8, lane: 0 }], // gap = 7
      dealer,
      rng: seededRng(101),
    });
    // Fire 9 (overshoot = 2 -> col 8 + 2 = 10 cliff slam! damage = (9 - 4) + 2 cliff = 7)
    bossBattle = { ...bossBattle, hand: [blk(9, 'h9')] };
    bossBattle = addBlockFromHandToRail(bossBattle, 'h9');
    bossBattle = fireEquation(bossBattle, dealer, { rng: seededRng(101) });
    expect(bossBattle.enemies[0].col).toBe(10);
    expect(bossBattle.enemies[0].stability).toBe(9); // 16 - 7 = 9

    // Case 2: Domino chain collision with second enemy on same lane
    let duoBattle = createBattleState({
      zoneId: 'zone-1',
      encounterId: 'enc-domino',
      encounterKind: 'apprentice',
      playerSquadMember: save.squad[0],
      enemyBlueprints: [FIGURA_BY_ID.boatlet, FIGURA_BY_ID.triling],
      enemyPositions: [
        { col: 5, lane: 0 }, // gap 4, stability 8
        { col: 7, lane: 0 }, // behind on same lane, stability 7
      ],
      lanes: 1,
      dealer,
      rng: seededRng(102),
    });
    duoBattle = { ...duoBattle, hand: [blk(7, 'h7')] }; // overshoot 3 -> desired col 8 slams into col 7!
    duoBattle = addBlockFromHandToRail(duoBattle, 'h7');
    duoBattle = fireEquation(duoBattle, dealer, { rng: seededRng(102) });

    expect(duoBattle.enemies[0].col).toBe(6); // stopped directly before blocker at col 7
    expect(duoBattle.enemies[1].stability).toBe(5); // 7 - 2 domino collision damage!
    expect(selectEnemyTarget(duoBattle, 1).activeEnemyIndex).toBe(1);
  });

  it('handles Cozy Mode live toggle, Tape-Patch heal, latch timeout, and defeat', () => {
    const save = createInitialSave(1000);
    const dealer = new AdaptiveBlockDealer();
    let state = createBattleState({
      zoneId: 'zone-1',
      encounterId: 'enc-latch',
      encounterKind: 'boss',
      playerSquadMember: { ...save.squad[0], hp: 3, maxHp: 15, armor: 0 },
      enemyBlueprints: [FIGURA_BY_ID.decastag],
      dealer,
      rng: seededRng(202),
    });

    // Tape patch heals +8 HP (3 -> 11)
    state = useTapePatch(state);
    expect(state.player.hp).toBe(11);

    // Fire 1 -> enters balance_latch
    state = { ...state, hand: [blk(1, 'h1')] };
    state = addBlockFromHandToRail(state, 'h1');
    state = fireEquation(state, dealer, { rng: seededRng(202) });
    expect(state.phase).toBe('balance_latch');

    // Toggle Cozy Mode on mid-latch -> timer pauses
    state = setCozyMode(state, true);
    const latchDur = state.latch!.durationMs;
    const paused = tickLatch(state, 99999, dealer);
    expect(paused.phase).toBe('balance_latch');
    expect(paused.latch?.timeRemainingMs).toBe(latchDur);

    // Toggle Cozy Mode off and let timer expire -> player takes damage
    state = setCozyMode(paused, false);
    state = tickLatch(state, latchDur + 100, dealer, { rng: seededRng(203) });
    expect(state.phase).toBe('player_input');
    expect(state.player.hp).toBeLessThan(11);

    // Drop HP to 1 and time out again -> defeat
    state = {
      ...state,
      player: { ...state.player, hp: 1, stability: 1 },
      hand: [blk(1, 'h2')],
    };
    state = addBlockFromHandToRail(state, 'h2');
    state = fireEquation(state, dealer, { rng: seededRng(204) });
    state = tickLatch(state, (state.latch?.durationMs ?? BASE_LATCH_DURATION_MS) + 100, dealer, { rng: seededRng(205) });
    expect(state.phase).toBe('defeat');
    expect(state.player.hp).toBe(0);
  });
});

describe('ProgressionEngine', () => {
  it('initializes Zone 1 save, heals for free at Origami Press, and buys Gachapon items', () => {
    const initial = createInitialSave(1000);
    expect(initial.squad.map((s) => s.blueprintId)).toEqual(['tapelash', 'flapkit']);
    expect(initial.stamps).toBe(30);
    expect(initial.unitMiteCount).toBe(8);
    expect(initial.folio.tapelash.captured).toBe(true);
    expect(initial.folio.flapkit.captured).toBe(true);
    expect(initial.unlockedZones).toEqual(['zone-1']);
    expect(initial.unlockedBridges).toEqual([]);

    // Free heal at Origami Press
    const damaged = {
      ...initial,
      squad: initial.squad.map((m) => ({ ...m, hp: 2 })),
    };
    const healed = healSquadAtOrigamiPress(damaged, 2000);
    expect(healed.squad[0].hp).toBe(healed.squad[0].maxHp);
    expect(healed.stamps).toBe(30);

    // Buy Ten-Magnet Sticker (20 stamps) -> 10 stamps remaining
    const buySticker = buyGachaponItem(healed, 'item-sticker-ten-magnet', 3000);
    expect(buySticker.ok).toBe(true);
    expect(buySticker.save.stamps).toBe(10);
    expect(buySticker.save.inventory.stickers).toContain('ten_magnet');
    expect(buySticker.save.squad[0].stickers).toContain('ten_magnet');

    // Insufficient stamps for Foil Compass (25 stamps)
    const tooExpensive = buyGachaponItem(buySticker.save, 'item-foil-compass', 4000);
    expect(tooExpensive.ok).toBe(false);
    expect(tooExpensive.save.stamps).toBe(10);
  });

  it('tracks Unit-Mite captures, welds 10x Unit-Mite into Rodtower-10, and records boss clear', () => {
    const dealer = new AdaptiveBlockDealer();
    let save = createInitialSave(1000);
    expect(canFuseUnitMites(save)).toBe(false);

    // Simulate capturing 2 Unit-Mites (8 -> 10)
    for (let i = 0; i < 2; i += 1) {
      let battle = createBattleState({
        zoneId: 'zone-1',
        encounterId: `mite-${i}`,
        encounterKind: 'wild',
        playerSquadMember: save.squad[0],
        enemyBlueprints: [FIGURA_BY_ID.unitmite],
        enemyPositions: [{ col: 7, lane: 0 }],
        dealer,
        rng: seededRng(300 + i),
      });
      battle = { ...battle, hand: [blk(4, 'm1'), blk(1, 'm2')] };
      battle = addBlockFromHandToRail(battle, 'm1');
      battle = addBlockFromHandToRail(battle, 'm2');
      battle = fireEquation(battle, dealer, { rng: seededRng(300 + i) });
      expect(battle.phase).toBe('captured');

      save = recordBattleOutcome(save, battle, 5000 + i);
    }

    expect(save.unitMiteCount).toBe(10);
    expect(save.folio.unitmite.captured).toBe(true);
    expect(save.folio.unitmite.foil).toBe(true);
    expect(save.stats.exactZeroStreak).toBe(2);
    expect(canFuseUnitMites(save)).toBe(true);

    // Weld 10 Unit-Mites into Rodtower-10!
    const fused = fuseUnitMitesToRodtower(save, 6000);
    expect(fused.ok).toBe(true);
    expect(fused.save.unitMiteCount).toBe(0);
    expect(fused.save.folio.rodtower10.captured).toBe(true);
    expect(fused.save.squad.some((s) => s.blueprintId === 'rodtower10')).toBe(true);
    expect(fused.save.stats.base10Fusions).toBe(1);

    // Record Zone 1 Boss defeat -> Zone 1 cleared & Zone 2 unlocked
    const bossVictory = {
      ...createBattleState({
        zoneId: 'zone-1',
        encounterId: 'boss-una',
        encounterKind: 'boss',
        playerSquadMember: fused.save.squad[0],
        enemyBlueprints: [FIGURA_BY_ID.decastag],
        dealer,
        rng: seededRng(400),
      }),
      phase: 'victory' as const,
      rewardStamps: 40,
    };
    const afterBoss = recordBattleOutcome(fused.save, bossVictory, 7000);
    expect(afterBoss.stats.zonesCleared).toContain('zone-1');
    expect(afterBoss.unlockedZones).toContain('zone-2');
  });

  it('creates Overworld state, unfolds bridges, and runs an 8-node Looseleaf Draft', () => {
    const save = createInitialSave(1000);
    const overworld = createInitialOverworldState(save);
    expect(overworld.zoneId).toBe('zone-1');
    expect(overworld.unlockedBridges).toEqual([]);
    expect(overworld.spawns.length).toBeGreaterThan(0);

    const unlocked = unlockOverworldBridge(save, overworld, 'bridge_lock_1', 2000);
    expect(unlocked.newlyUnlocked).toBe(true);
    expect(unlocked.save.unlockedBridges).toContain('bridge_lock_1');
    expect(unlocked.overworld.unlockedBridges).toContain('bridge_lock_1');

    // 8-node Looseleaf Draft run
    let run = createDraftRun({
      classId: 'origami_folder',
      zoneId: 'zone-1',
      targetSkill: 'bonds_to_10',
      cozyMode: true,
    });
    expect(run.nodes).toHaveLength(8);
    expect(run.nodes.map((n) => n.kind)).toEqual([
      'wild_diorama',
      'balance_trial',
      'gachapon_kiosk',
      'wild_diorama',
      'fusion_anvil',
      'origami_press',
      'alpha_construct',
      'boss_architect',
    ]);
    expect(run.nodes[0].unlocked).toBe(true);
    expect(run.nodes[1].unlocked).toBe(false);

    for (let i = 0; i < 8; i += 1) {
      run = completeDraftNode(run, i, i === 0 ? 'pipcub' : undefined);
    }
    expect(run.completed).toBe(true);
    expect(run.active).toBe(false);
    expect(run.draftSquadIds).toContain('pipcub');
  });
});

describe('Grade 1 -> Grade 3 Difficulty Scaling (Zone-Independent)', () => {
  it('snaps slider values to 0.5 detents and scales Zone 1 combat & [x ARRAY] cleanly', () => {
    expect(normalizeGradeLevel(0.2)).toBe(1);
    expect(normalizeGradeLevel(1.4)).toBe(1.5);
    expect(normalizeGradeLevel(2.1)).toBe(2);
    expect(normalizeGradeLevel(2.6)).toBe(2.5);
    expect(normalizeGradeLevel(4.8)).toBe(3);

    const g1 = getGradeProfile(1);
    const g3 = getGradeProfile(3);
    expect(g1.arrayUnlocked).toBe(false);
    expect(g3.arrayUnlocked).toBe(true);
    expect(g3.dealTenRods).toBe(true);

    // Enemy stats stay strictly within countable 10-pip Visible Quantity caps (Stability <= 30, Armor <= 6)
    const pipG1 = scaleEnemyStatsForGrade(FIGURA_BY_ID.pipcub, 1, false);
    const pipG3 = scaleEnemyStatsForGrade(FIGURA_BY_ID.pipcub, 3, false);
    const bossG3 = scaleEnemyStatsForGrade(FIGURA_BY_ID.decastag, 3, true);
    expect(pipG3.stability).toBeGreaterThan(pipG1.stability);
    expect(pipG3.stability).toBeLessThanOrEqual(26);
    expect(bossG3.stability).toBeLessThanOrEqual(30);
    expect(bossG3.armor).toBeLessThanOrEqual(6);

    // Zone 1 battle at Grade 3 unlocks [x ARRAY] immediately and deals Ten-Rods / higher-value blocks
    const save = createInitialSave(1000);
    const dealer = new AdaptiveBlockDealer();
    let battleG3 = createBattleState({
      zoneId: 'zone-1',
      encounterId: 'enc-g3',
      encounterKind: 'wild',
      playerSquadMember: save.squad[0],
      enemyBlueprints: [FIGURA_BY_ID.clackstack],
      gradeLevel: 3,
      dealer,
      rng: seededRng(777),
    });
    expect(battleG3.gradeLevel).toBe(3);
    expect(battleG3.arrayUnlocked).toBe(true);
    expect(battleG3.player.maxHp).toBeGreaterThan(save.squad[0].maxHp);
    expect(battleG3.enemies[0].stability).toBeGreaterThan(FIGURA_BY_ID.clackstack.baseStability);

    // Exact-Multiple-of-10 capture (e.g. 4 x 5 = 20 on exact_ten Clackstack at Grade 3)
    battleG3 = { ...battleG3, hand: [blk(4, 'm1'), blk(5, 'm2')] };
    battleG3 = addBlockFromHandToRail(battleG3, 'm1');
    battleG3 = pushOperator(battleG3, 'x');
    battleG3 = addBlockFromHandToRail(battleG3, 'm2');
    expect(battleG3.lastEvaluation.result).toBe(20);
    expect(battleG3.lastEvaluation.willExactTenCapture).toBe(true);

    // Live Grade slider mid-battle rebalances smoothly
    const downgraded = setBattleGradeLevel(battleG3, 1);
    expect(downgraded.gradeLevel).toBe(1);
    expect(downgraded.arrayUnlocked).toBe(false);

    // Ruler Bridge puzzles scale from Make-10 (G1) to Multiplication Factor (G3)
    expect(getBridgePuzzleForGrade('bridge_lock_1', 1).answer).toBe(4); // 6 + 4 = 10
    expect(getBridgePuzzleForGrade('bridge_lock_1', 2).answer).toBe(8); // 12 + 8 = 20
    expect(getBridgePuzzleForGrade('bridge_lock_1', 3).answer).toBe(6); // 4 x 6 = 24
  });

  it('produces Grade 3 multiplication Balance Latches regardless of zone', () => {
    const latchG3 = createBalanceLatch({
      incomingDamage: 4,
      gradeLevel: 3,
      rng: () => 0.05, // selects first mode in G3: mul_array
    });
    expect(latchG3.mode).toBe('mul_array');
    expect(latchG3.leftValue * latchG3.missingAnswer).toBe(latchG3.targetTotal);
    expect(latchG3.missingAnswer).toBeGreaterThanOrEqual(1);
    expect(latchG3.missingAnswer).toBeLessThanOrEqual(9);
  });
});
