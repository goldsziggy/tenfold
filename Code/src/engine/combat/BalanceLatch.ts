import type {
  BalanceLatchState,
  GradeLevel,
  LatchMode,
  TargetFact,
} from '../../contracts/tenfold.types.ts';
import {
  getGradeProfile,
  pickLatchModeForGrade,
} from '../progression/GradeDifficulty.ts';

export const BASE_LATCH_DURATION_MS = 7500;

export interface CreateBalanceLatchOptions {
  incomingDamage: number;
  gradeLevel?: GradeLevel;
  zoneNumber?: number; // deprecated fallback, difficulty scales by gradeLevel
  cozyMode?: boolean;
  compassBonusMs?: number;
  targetFacts?: TargetFact[];
  mode?: LatchMode;
  rng?: () => number;
}

export interface SubmitLatchResult {
  latch: BalanceLatchState;
  negated: boolean;
  reboundDamage: number;
}

function pickRandomInt(min: number, max: number, rng: () => number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function buildLatchFromFact(
  fact: TargetFact
): { mode: LatchMode; leftValue: number; targetTotal: number; missingAnswer: number; promptLabel: string } | null {
  if (fact.op === 'add') {
    if (fact.a >= 1 && fact.a <= 9 && fact.b >= 1 && fact.b <= 9) {
      if (fact.a + fact.b === 10) {
        return {
          mode: 'make_10',
          leftValue: fact.a,
          targetTotal: 10,
          missingAnswer: fact.b,
          promptLabel: `${fact.a} + _ = 10`,
        };
      }
      if (fact.a + fact.b > 10) {
        // Practice bridging-10 step: a + _ = 10
        const missing = 10 - fact.a;
        return {
          mode: 'make_10',
          leftValue: fact.a,
          targetTotal: 10,
          missingAnswer: missing,
          promptLabel: `${fact.a} + _ = 10`,
        };
      }
    }
    if (fact.a >= 11 && fact.a <= 19 && fact.b >= 1 && fact.b <= 9 && fact.a + fact.b === 20) {
      return {
        mode: 'make_20',
        leftValue: fact.a,
        targetTotal: 20,
        missingAnswer: fact.b,
        promptLabel: `${fact.a} + _ = 20`,
      };
    }
  } else if (fact.op === 'sub') {
    if (fact.a >= 11 && fact.a <= 19) {
      const missing = fact.a - 10;
      return {
        mode: 'sub_to_10',
        leftValue: fact.a,
        targetTotal: 10,
        missingAnswer: missing,
        promptLabel: `${fact.a} - _ = 10`,
      };
    }
  } else if (fact.op === 'mul') {
    if (fact.a >= 2 && fact.a <= 9 && fact.b >= 1 && fact.b <= 9) {
      const targetTotal = fact.a * fact.b;
      return {
        mode: 'mul_array',
        leftValue: fact.a,
        targetTotal,
        missingAnswer: fact.b,
        promptLabel: `${fact.a} x _ = ${targetTotal}`,
      };
    }
  }

  return null;
}

function buildLatchForMode(
  mode: LatchMode,
  rng: () => number,
  gradeLevel: GradeLevel = 1
): { mode: LatchMode; leftValue: number; targetTotal: number; missingAnswer: number; promptLabel: string } {
  switch (mode) {
    case 'make_10': {
      const leftValue = pickRandomInt(1, 9, rng);
      const missingAnswer = 10 - leftValue;
      return {
        mode: 'make_10',
        leftValue,
        targetTotal: 10,
        missingAnswer,
        promptLabel: `${leftValue} + _ = 10`,
      };
    }
    case 'make_20': {
      const leftValue = pickRandomInt(11, 19, rng);
      const missingAnswer = 20 - leftValue;
      return {
        mode: 'make_20',
        leftValue,
        targetTotal: 20,
        missingAnswer,
        promptLabel: `${leftValue} + _ = 20`,
      };
    }
    case 'sub_to_10': {
      const leftValue = pickRandomInt(11, 19, rng);
      const missingAnswer = leftValue - 10;
      return {
        mode: 'sub_to_10',
        leftValue,
        targetTotal: 10,
        missingAnswer,
        promptLabel: `${leftValue} - _ = 10`,
      };
    }
    case 'mul_array': {
      const isGrade3 = gradeLevel >= 3;
      const leftValue = isGrade3 ? pickRandomInt(3, 8, rng) : pickRandomInt(2, 5, rng);
      const missingAnswer = isGrade3 ? pickRandomInt(3, 9, rng) : pickRandomInt(2, 6, rng);
      const targetTotal = leftValue * missingAnswer;
      return {
        mode: 'mul_array',
        leftValue,
        targetTotal,
        missingAnswer,
        promptLabel: `${leftValue} × _ = ${targetTotal}`,
      };
    }
  }
}

export function createBalanceLatch(options: CreateBalanceLatchOptions): BalanceLatchState {
  const rng = options.rng ?? Math.random;
  const gradeLevel: GradeLevel = options.gradeLevel ?? 1;
  const profile = getGradeProfile(gradeLevel);
  const durationMs = profile.latchDurationMs + Math.max(0, options.compassBonusMs ?? 0);
  const incomingDamage = Math.max(1, Math.round(options.incomingDamage));

  let problem: {
    mode: LatchMode;
    leftValue: number;
    targetTotal: number;
    missingAnswer: number;
    promptLabel: string;
  } | null = null;

  if (!options.mode && options.targetFacts && options.targetFacts.length > 0) {
    const idx = Math.floor(rng() * options.targetFacts.length);
    const chosen = options.targetFacts[idx];
    problem = buildLatchFromFact(chosen);
  }

  if (!problem) {
    const mode = options.mode ?? pickLatchModeForGrade(gradeLevel, rng);
    problem = buildLatchForMode(mode, rng, gradeLevel);
  }

  return {
    active: true,
    mode: problem.mode,
    promptLabel: problem.promptLabel,
    leftValue: problem.leftValue,
    targetTotal: problem.targetTotal,
    missingAnswer: problem.missingAnswer,
    incomingDamage,
    durationMs,
    timeRemainingMs: durationMs,
    cozyPaused: Boolean(options.cozyMode),
    resolved: false,
    success: false,
    enteredValue: null,
  };
}

export function tickBalanceLatch(
  latch: BalanceLatchState,
  dtMs: number
): BalanceLatchState {
  if (!latch.active || latch.resolved || latch.cozyPaused || dtMs <= 0) {
    return latch;
  }

  const nextRemaining = Math.max(0, latch.timeRemainingMs - dtMs);
  if (nextRemaining <= 0) {
    return {
      ...latch,
      timeRemainingMs: 0,
      active: false,
      resolved: true,
      success: false,
    };
  }

  return {
    ...latch,
    timeRemainingMs: nextRemaining,
  };
}

export function submitBalanceLatchAnswer(
  latch: BalanceLatchState,
  digit: number
): SubmitLatchResult {
  if (latch.resolved) {
    return {
      latch,
      negated: latch.success,
      reboundDamage: latch.success ? latch.missingAnswer : 0,
    };
  }

  const success = digit === latch.missingAnswer;
  const nextLatch: BalanceLatchState = {
    ...latch,
    active: false,
    resolved: true,
    success,
    enteredValue: digit,
  };

  return {
    latch: nextLatch,
    negated: success,
    reboundDamage: success ? latch.missingAnswer : 0,
  };
}
