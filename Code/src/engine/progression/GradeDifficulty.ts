import type {
  FiguraBlueprint,
  GradeDifficultyProfile,
  GradeLevel,
  LatchMode,
} from '../../contracts/tenfold.types.ts';

export const GRADE_LEVELS: readonly GradeLevel[] = [1, 1.5, 2, 2.5, 3] as const;

export const GRADE_PROFILES: Record<GradeLevel, GradeDifficultyProfile> = {
  1: {
    gradeLevel: 1,
    label: 'Grade 1',
    shortLabel: 'G1',
    mathFocus: 'Subitizing 1-10, Number Bonds to 10 & Gap Counting',
    arrayUnlocked: false,
    dealTenRods: false,
    stabilityScale: 1.0,
    armorBonus: 0,
    enemyDamageBonus: 0,
    playerHpBonus: 0,
    latchDurationMs: 7800,
    latchModes: ['make_10'],
    exactMultipleOfTen: false,
    stampMultiplier: 1.0,
  },
  1.5: {
    gradeLevel: 1.5,
    label: 'Grade 1+',
    shortLabel: 'G1+',
    mathFocus: 'Grade 1 Honors — Bridging-10 & Teen Subtraction',
    arrayUnlocked: false,
    dealTenRods: false,
    stabilityScale: 1.25,
    armorBonus: 0,
    enemyDamageBonus: 0,
    playerHpBonus: 2,
    latchDurationMs: 7300,
    latchModes: ['make_10', 'sub_to_10'],
    exactMultipleOfTen: false,
    stampMultiplier: 1.1,
  },
  2: {
    gradeLevel: 2,
    label: 'Grade 2',
    shortLabel: 'G2',
    mathFocus: 'Base-10 Ten-Rods, Regrouping & Make-20 Balances',
    arrayUnlocked: false,
    dealTenRods: true,
    stabilityScale: 1.5,
    armorBonus: 1,
    enemyDamageBonus: 1,
    playerHpBonus: 5,
    latchDurationMs: 6900,
    latchModes: ['make_20', 'sub_to_10'],
    exactMultipleOfTen: true,
    stampMultiplier: 1.2,
  },
  2.5: {
    gradeLevel: 2.5,
    label: 'Grade 2+',
    shortLabel: 'G2+',
    mathFocus: 'Grade 2 Honors — Early [× ARRAY] & Equal Groups',
    arrayUnlocked: true,
    dealTenRods: true,
    stabilityScale: 1.85,
    armorBonus: 1,
    enemyDamageBonus: 1,
    playerHpBonus: 8,
    latchDurationMs: 6500,
    latchModes: ['make_20', 'mul_array'],
    exactMultipleOfTen: true,
    stampMultiplier: 1.3,
  },
  3: {
    gradeLevel: 3,
    label: 'Grade 3',
    shortLabel: 'G3',
    mathFocus: 'Multiplication Arrays, Factor Latches & Two-Step Equations',
    arrayUnlocked: true,
    dealTenRods: true,
    stabilityScale: 2.2,
    armorBonus: 2,
    enemyDamageBonus: 2,
    playerHpBonus: 10,
    latchDurationMs: 6200,
    latchModes: ['mul_array', 'make_20'],
    exactMultipleOfTen: true,
    stampMultiplier: 1.45,
  },
};

/**
 * Clamps and snaps any numeric input onto the nearest Grade 1..3 slider detent (0.5 step).
 */
export function normalizeGradeLevel(raw: unknown): GradeLevel {
  const numeric = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(numeric)) return 1;
  const clamped = Math.max(1, Math.min(3, numeric));
  const snapped = Math.round(clamped * 2) / 2;
  if (snapped === 1 || snapped === 1.5 || snapped === 2 || snapped === 2.5 || snapped === 3) {
    return snapped;
  }
  return 1;
}

export function parseGradeLevelFromSearch(search?: string): GradeLevel | null {
  const rawSearch =
    search !== undefined
      ? search
      : typeof window !== 'undefined' && window.location
        ? window.location.search
        : '';
  if (!rawSearch) return null;
  const params = new URLSearchParams(rawSearch);
  const raw = params.get('gradeLevel') ?? params.get('grade');
  if (raw === null || raw.trim() === '') return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return null;
  return normalizeGradeLevel(parsed);
}

export function getGradeProfile(gradeLevel: GradeLevel | number = 1): GradeDifficultyProfile {
  const normalized = normalizeGradeLevel(gradeLevel);
  return GRADE_PROFILES[normalized];
}

export function formatGradeLabel(gradeLevel: GradeLevel | number): string {
  return getGradeProfile(gradeLevel).label;
}

export function pickLatchModeForGrade(gradeLevel: GradeLevel | number, rng: () => number): LatchMode {
  const profile = getGradeProfile(gradeLevel);
  const modes = profile.latchModes;
  if (modes.length === 1) return modes[0];
  return modes[Math.floor(rng() * modes.length) % modes.length];
}

/**
 * Scales wild/boss enemy stats for the selected grade while strictly preserving
 * the Visible Quantity & Material Law (Stability 5..30, Armor 0..6).
 */
export function scaleEnemyStatsForGrade(
  blueprint: FiguraBlueprint,
  gradeLevel: GradeLevel | number,
  isBoss: boolean
): { stability: number; hp: number; armor: number; incomingDamage: number } {
  const profile = getGradeProfile(gradeLevel);
  const rawStability = Math.round(blueprint.baseStability * profile.stabilityScale);
  const stabilityCap = isBoss ? 30 : 26;
  const stability = Math.max(5, Math.min(stabilityCap, rawStability));
  const hp = Math.max(stability, Math.min(40, Math.round(blueprint.baseHp * profile.stabilityScale)));
  const armor = Math.max(0, Math.min(6, blueprint.baseArmor + profile.armorBonus));
  const baseStrike = Math.max(2, Math.round(blueprint.tensionForce / 2));
  const incomingDamage = Math.max(2, Math.min(6, baseStrike + profile.enemyDamageBonus));

  return { stability, hp, armor, incomingDamage };
}

export function scalePlayerHpForGrade(
  baseHp: number,
  baseMaxHp: number,
  gradeLevel: GradeLevel | number
): { hp: number; maxHp: number } {
  const profile = getGradeProfile(gradeLevel);
  const maxHp = Math.max(10, Math.min(40, baseMaxHp + profile.playerHpBonus));
  const ratio = baseMaxHp > 0 ? baseHp / baseMaxHp : 1;
  const hp = Math.max(1, Math.min(maxHp, Math.round(maxHp * ratio)));
  return { hp, maxHp };
}

export interface BridgeLockPuzzle {
  bridgeId: string;
  title: string;
  equationPrompt: string;
  answer: number;
  solvedEquation: string;
  hint: string;
}

export function getBridgePuzzleForGrade(
  bridgeId: string,
  gradeLevel: GradeLevel | number
): BridgeLockPuzzle {
  const grade = normalizeGradeLevel(gradeLevel);
  const isNorth = bridgeId === 'bridge_lock_2';

  if (grade === 1) {
    return isNorth
      ? {
          bridgeId,
          title: 'NORTH RULER SPAN · MAKE 10',
          equationPrompt: '7 + [ ? ] = 10',
          answer: 3,
          solvedEquation: '7 + 3 = 10',
          hint: 'Tap the missing number bond to 10 (Grade 1).',
        }
      : {
          bridgeId,
          title: 'RULER BRIDGE 1–10 · MAKE 10',
          equationPrompt: '6 + [ ? ] = 10',
          answer: 4,
          solvedEquation: '6 + 4 = 10',
          hint: 'Tap the missing number bond to 10 (Grade 1).',
        };
  }

  if (grade === 1.5) {
    return isNorth
      ? {
          bridgeId,
          title: 'NORTH RULER SPAN · TEEN DIFFERENCE',
          equationPrompt: '14 - [ ? ] = 10',
          answer: 4,
          solvedEquation: '14 - 4 = 10',
          hint: 'Subtract down to 10 to unlock the north bridge (Grade 1+).',
        }
      : {
          bridgeId,
          title: 'RULER BRIDGE · BRIDGING 10',
          equationPrompt: '8 + [ ? ] = 15',
          answer: 7,
          solvedEquation: '8 + 7 = 15',
          hint: 'Bridge through 10 (8 + 2 + 5) to unfold the ruler bridge (Grade 1+).',
        };
  }

  if (grade === 2) {
    return isNorth
      ? {
          bridgeId,
          title: 'NORTH RULER SPAN · UNBUNDLE TO 10',
          equationPrompt: '17 - [ ? ] = 10',
          answer: 7,
          solvedEquation: '17 - 7 = 10',
          hint: 'Unbundle the ones to land on exact 10 (Grade 2).',
        }
      : {
          bridgeId,
          title: 'RULER BRIDGE · MAKE 20',
          equationPrompt: '12 + [ ? ] = 20',
          answer: 8,
          solvedEquation: '12 + 8 = 20',
          hint: 'Complete the second Ten-Rod to reach 20 (Grade 2).',
        };
  }

  if (grade === 2.5) {
    return isNorth
      ? {
          bridgeId,
          title: 'NORTH RULER SPAN · EQUAL GROUPS',
          equationPrompt: '5 × [ ? ] = 20',
          answer: 4,
          solvedEquation: '5 × 4 = 20',
          hint: 'Skip-count by 5s to find the missing group count (Grade 2+).',
        }
      : {
          bridgeId,
          title: 'RULER BRIDGE · ARRAY LOCK',
          equationPrompt: '3 × [ ? ] = 12',
          answer: 4,
          solvedEquation: '3 × 4 = 12',
          hint: 'Find the missing factor in the 3-row array (Grade 2+).',
        };
  }

  return isNorth
    ? {
        bridgeId,
        title: 'NORTH RULER SPAN · FACTOR LOCK',
        equationPrompt: '3 × [ ? ] = 27',
        answer: 9,
        solvedEquation: '3 × 9 = 27',
        hint: 'Solve the Grade 3 multiplication factor to unfold the north span.',
      }
    : {
        bridgeId,
        title: 'RULER BRIDGE · ARRAY FACTOR',
        equationPrompt: '4 × [ ? ] = 24',
        answer: 6,
        solvedEquation: '4 × 6 = 24',
        hint: 'Solve the Grade 3 multiplication factor to unfold the ruler bridge.',
      };
}
