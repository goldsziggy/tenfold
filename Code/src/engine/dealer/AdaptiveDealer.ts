import type { GradeLevel, SnapBlock, TargetFact } from '../../contracts/tenfold.types.ts';
import { getGradeProfile } from '../progression/GradeDifficulty.ts';

export interface DealHandOptions {
  gap: number;
  targetStability: number;
  captureMode: 'exact_zero' | 'exact_ten';
  gradeLevel?: GradeLevel;
  handSize?: number;
  hasTenMagnet?: boolean;
  rng?: () => number;
}

function clampBlockValue(v: number, allowTen = false): number {
  return Math.max(1, Math.min(allowTen ? 10 : 9, Math.round(v)));
}

function pickRandomInt(min: number, max: number, rng: () => number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function hasMakeTenPair(values: number[]): boolean {
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      if (values[i] + values[j] === 10) return true;
    }
  }
  return false;
}

function canReachViaAddSub(values: number[], target: number, allowMul = false): boolean {
  if (target <= 0) return false;
  if (values.includes(target)) return true;

  // Check pairs (a + b, |a - b|, and a * b when arrays unlocked)
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      if (values[i] + values[j] === target) return true;
      if (Math.abs(values[i] - values[j]) === target) return true;
      if (allowMul && values[i] * values[j] === target) return true;
    }
  }

  // Check triples with +/- (and a * b +/- c when arrays unlocked)
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      for (let k = j + 1; k < values.length; k += 1) {
        const a = values[i];
        const b = values[j];
        const c = values[k];
        if (
          a + b + c === target ||
          a + b - c === target ||
          a + c - b === target ||
          b + c - a === target
        ) {
          return true;
        }
        if (
          allowMul &&
          (a * b + c === target ||
            a * b - c === target ||
            a * c + b === target ||
            a * c - b === target ||
            b * c + a === target ||
            b * c - a === target)
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Checks whether `values` can form `target` via `+`, `-`, `x` (when unlocked), or 1 clean Split.
 */
export function canReachTargetWithAddSubSplit(
  values: number[],
  target: number,
  allowMul = false
): boolean {
  if (target <= 0) return false;
  if (canReachViaAddSub(values, target, allowMul)) return true;

  // Check 1 clean Split of any single block v >= 2 into [left, v - left]
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v < 2) continue;
    if (target < v) {
      // Direct split produces [target, v - target]
      return true;
    }
    const rest = values.filter((_, idx) => idx !== i);
    for (let left = 1; left < v; left += 1) {
      const right = v - left;
      if (canReachViaAddSub([...rest, left, right], target, allowMul)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Extracts `1..9` practice values (including bridging-10 partner parts) from a queued TargetFact.
 */
export function extractFactBlockCandidates(fact: TargetFact): number[] {
  const candidates: number[] = [];
  const pushValid = (n: number): void => {
    if (Number.isInteger(n) && n >= 1 && n <= 9 && !candidates.includes(n)) {
      candidates.push(n);
    }
  };

  if (fact.op === 'add') {
    pushValid(fact.a);
    pushValid(fact.b);
    // Bridging-10 partners (e.g. 8 + 7 -> 8, 7, 2, 5)
    if (fact.a >= 1 && fact.a <= 9 && fact.b >= 1 && fact.b <= 9 && fact.a + fact.b > 10) {
      const toTen = 10 - fact.a;
      const remainder = fact.b - toTen;
      pushValid(toTen);
      pushValid(remainder);
    }
  } else if (fact.op === 'sub') {
    pushValid(fact.b);
    const diff = fact.a - fact.b;
    pushValid(diff);
    if (fact.a > 10 && fact.a < 20) {
      const downToTen = fact.a - 10;
      const leftover = fact.b - downToTen;
      pushValid(downToTen);
      pushValid(leftover);
    } else {
      pushValid(fact.a);
    }
  } else if (fact.op === 'mul') {
    pushValid(fact.a);
    pushValid(fact.b);
  }

  return candidates;
}

function pickPairForTarget(target: number, rng: () => number): [number, number] {
  if (target <= 1) {
    // e.g. 4 and 3 (4 - 3 = 1) or [1, x]
    const low = pickRandomInt(2, 6, rng);
    return [1, low];
  }
  if (target <= 9) {
    // Split into two addends a + b = target
    const a = pickRandomInt(1, target - 1, rng);
    return [a, target - a];
  }
  if (target <= 18) {
    const minA = Math.max(1, target - 9);
    const maxA = Math.min(9, target - 1);
    const a = pickRandomInt(minA, maxA, rng);
    return [a, target - a];
  }
  return [9, 9];
}

export class AdaptiveBlockDealer {
  private queue: TargetFact[] = [];
  private nextBlockId = 1;
  private factCursor = 0;

  queueTargetFacts(facts: TargetFact[]): { queued: number; totalQueue: number } {
    let added = 0;
    for (const fact of facts) {
      if (
        (fact.op === 'add' || fact.op === 'sub' || fact.op === 'mul') &&
        Number.isFinite(fact.a) &&
        Number.isFinite(fact.b)
      ) {
        this.queue.push({
          op: fact.op,
          a: Math.trunc(fact.a),
          b: Math.trunc(fact.b),
          weight: fact.weight ?? 1,
        });
        added += 1;
      }
    }
    return { queued: added, totalQueue: this.queue.length };
  }

  getQueuedFacts(): TargetFact[] {
    return this.queue.map((f) => ({ ...f }));
  }

  clearQueue(): void {
    this.queue = [];
    this.factCursor = 0;
  }

  private pickWeightedFact(): TargetFact | null {
    if (this.queue.length === 0) return null;
    // Rotate through queued facts, prioritizing higher-weight entries
    const sorted = [...this.queue].sort((a, b) => (b.weight ?? 1) - (a.weight ?? 1));
    const fact = sorted[this.factCursor % sorted.length];
    this.factCursor += 1;
    return fact;
  }

  dealHand(options: DealHandOptions): SnapBlock[] {
    const profile = getGradeProfile(options.gradeLevel ?? 1);
    const allowMul = profile.arrayUnlocked;
    const handSize = Math.max(3, options.handSize ?? (profile.gradeLevel >= 2 ? 5 : 5));
    const rng = options.rng ?? Math.random;
    const gap = Math.max(1, Math.trunc(options.gap));
    const targetStability = Math.max(1, Math.trunc(options.targetStability));
    const needMakeTen = Boolean(options.hasTenMagnet) || options.captureMode === 'exact_ten';

    const values: number[] = [];

    // 1. Mercy Remainder ergonomics: when targetStability === 1, guarantee a [1] cube in hand
    if (targetStability === 1) {
      values.push(1);
    }

    // 2. If queued TargetFacts exist, inject organic practice blocks (a, b, or bridging-10 parts)
    const activeFact = this.pickWeightedFact();
    if (activeFact) {
      const factCandidates = extractFactBlockCandidates(activeFact);
      const maxInject = Math.min(2, factCandidates.length, Math.max(1, handSize - 2));
      for (let i = 0; i < maxInject && values.length < handSize; i += 1) {
        values.push(factCandidates[i]);
      }
    }

    // 2b. Grade-scaled tactile hand seeding:
    // - Grade 2+: seed a golden [10] Ten-Rod for place-value regrouping & unbundling when target >= 10
    if (profile.dealTenRods && targetStability >= 10 && values.length < handSize - 2) {
      values.push(10);
    }
    // - Grade 2.5 & 3: seed a clean factor pair when multiplication arrays are unlocked & target >= 12
    if (allowMul && targetStability >= 12 && values.length + 2 <= handSize) {
      const factorPairs: Array<[number, number]> = [];
      for (let a = 2; a <= 7; a += 1) {
        for (let b = 2; b <= 9; b += 1) {
          if (a * b === targetStability || Math.abs(a * b - targetStability) <= 2) {
            factorPairs.push([a, b]);
          }
        }
      }
      if (factorPairs.length > 0) {
        const [fa, fb] = factorPairs[Math.floor(rng() * factorPairs.length)];
        values.push(fa, fb);
      }
    }

    // 3. Guarantee Make-10 complementary pair when Ten-Magnet or Exact-Ten capture mode is active
    if (needMakeTen && !hasMakeTenPair(values)) {
      const existingPartner = values.find((v) => v >= 1 && v <= 9);
      if (existingPartner !== undefined && values.length < handSize) {
        values.push(10 - existingPartner);
      } else if (values.length + 2 <= handSize) {
        const a = pickRandomInt(1, 9, rng);
        values.push(a, 10 - a);
      } else if (values.length >= 1) {
        const a = clampBlockValue(values[0]);
        values[values.length - 1] = 10 - a;
      }
    }

    // 4. Guarantee solvable path to exact `gap`
    if (!canReachTargetWithAddSubSplit(values, gap, allowMul)) {
      const remainingSlots = handSize - values.length;
      if (remainingSlots >= 2) {
        const [a, b] = pickPairForTarget(gap, rng);
        values.push(a, b);
      } else if (remainingSlots === 1) {
        // Check if one complementary block paired with an existing block hits gap
        let foundComplement: number | null = null;
        for (const existing of values) {
          const addNeeded = gap - existing;
          if (addNeeded >= 1 && addNeeded <= 9) {
            foundComplement = addNeeded;
            break;
          }
          const subNeeded = existing - gap;
          if (subNeeded >= 1 && subNeeded <= 9) {
            foundComplement = subNeeded;
            break;
          }
          const subHigher = existing + gap;
          if (subHigher >= 1 && subHigher <= 9) {
            foundComplement = subHigher;
            break;
          }
        }
        values.push(foundComplement ?? clampBlockValue(gap));
      } else {
        // Replace last non-critical slot with exact gap value (or complement)
        values[values.length - 1] = clampBlockValue(gap);
      }
    }

    // 5. Fill remaining slots with varied 1..9 blocks (preferring fact parts or stability helpers)
    const extraFactCandidates = activeFact ? extractFactBlockCandidates(activeFact) : [];
    const minRoll = profile.gradeLevel >= 2.5 ? 2 : 1;
    while (values.length < handSize) {
      // If stability isn't reachable yet and fits cleanly, help make stability reachable too
      if (
        targetStability <= 24 &&
        !canReachTargetWithAddSubSplit(values, targetStability, allowMul)
      ) {
        let stabilityHelper: number | null = null;
        for (const existing of values) {
          const diff = targetStability - existing;
          if (diff >= 1 && diff <= 9) {
            stabilityHelper = diff;
            break;
          }
          if (allowMul && existing >= 2 && targetStability % existing === 0) {
            const factor = targetStability / existing;
            if (factor >= 2 && factor <= 9) {
              stabilityHelper = factor;
              break;
            }
          }
        }
        if (stabilityHelper !== null) {
          values.push(stabilityHelper);
          continue;
        }
      }

      // Otherwise pull remaining bridging-10 candidate from active fact if available
      const unusedFactVal = extraFactCandidates.find((c) => !values.includes(c));
      if (unusedFactVal !== undefined) {
        values.push(unusedFactVal);
        continue;
      }

      values.push(pickRandomInt(minRoll, 9, rng));
    }

    // Final safety guarantee: ensure gap OR targetStability is always solvable (and Make-10 if requested)
    if (needMakeTen && !hasMakeTenPair(values)) {
      const anchor = clampBlockValue(values.find((v) => v >= 1 && v <= 9) ?? values[0]);
      values[values.length - 1] = clampBlockValue(10 - anchor);
    }

    if (
      !canReachTargetWithAddSubSplit(values, gap, allowMul) &&
      !canReachTargetWithAddSubSplit(values, targetStability, allowMul)
    ) {
      values[values.length - 1] = clampBlockValue(gap);
    }

    // Deterministic Fisher-Yates shuffle using provided rng
    for (let i = values.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = values[i];
      values[i] = values[j];
      values[j] = tmp;
    }

    return values.map((value) => {
      const clamped = clampBlockValue(value, profile.dealTenRods);
      return {
        id: `blk-${this.nextBlockId++}`,
        value: clamped,
        ...(clamped === 10 ? { isTenRod: true } : {}),
      };
    });
  }
}
