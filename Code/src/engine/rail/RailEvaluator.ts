import type {
  EquationEvaluation,
  RailOp,
  RailToken,
  SnapBlock,
} from '../../contracts/tenfold.types.ts';

let nextFusedRodCounter = 1;

function pad2(value: number): string {
  const abs = Math.abs(Math.trunc(value));
  const padded = String(abs).padStart(2, '0');
  return value < 0 ? `-${padded}` : padded;
}

function formatExpression(rail: RailToken[]): string {
  return rail
    .map((token) => (token.kind === 'block' ? String(token.block.value) : token.op))
    .join(' ');
}

function formatFlapExpression(rail: RailToken[]): string {
  return rail
    .map((token) => (token.kind === 'block' ? pad2(token.block.value) : token.op))
    .join(' ');
}

function detectTenForge(rail: RailToken[], result: number): boolean {
  // 1. A golden Ten-Rod or explicit 10-value block is on the rail
  for (const token of rail) {
    if (token.kind === 'block' && (token.block.isTenRod || token.block.value === 10)) {
      return true;
    }
  }

  // 2. Final positive result is 10 or a multiple of 10
  if (result > 0 && result % 10 === 0) {
    return true;
  }

  // 3. Any contiguous additive chain of blocks sums to 10 or a positive multiple of 10
  const additiveChains: number[][] = [];
  let currentChain: number[] = [];

  for (let i = 0; i < rail.length; i += 1) {
    const token = rail[i];
    if (token.kind === 'block') {
      currentChain.push(token.block.value);
    } else if (token.op !== '+') {
      if (currentChain.length > 0) {
        additiveChains.push(currentChain);
        currentChain = [];
      }
    }
  }
  if (currentChain.length > 0) {
    additiveChains.push(currentChain);
  }

  for (const chain of additiveChains) {
    for (let start = 0; start < chain.length; start += 1) {
      let sum = 0;
      for (let end = start; end < chain.length; end += 1) {
        sum += chain[end];
        if (sum > 0 && sum % 10 === 0) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Evaluates an OP-TEN magnetic snap-block rail expression with standard precedence
 * (`x` before `+` / `-`, left-to-right for `+` and `-`).
 */
export function evaluateRail(
  rail: RailToken[],
  targetGap: number,
  targetStability: number,
  targetArmor: number,
  captureMode: 'exact_zero' | 'exact_ten',
  abacusMultiplier = 1,
  isWild = true,
  exactMultipleOfTen = false
): EquationEvaluation {
  const emptyBase = (
    expression: string,
    displayFlap: string,
    errorReason: string
  ): EquationEvaluation => ({
    expression,
    displayFlap,
    result: null,
    valid: false,
    errorReason,
    hasTenForge: false,
    tenForgeBonus: 0,
    gap: targetGap,
    isBullseye: false,
    overshoot: 0,
    damagePreview: 0,
    willExactZeroCapture: false,
    willExactTenCapture: false,
    willTriggerMercyRemainder: false,
  });

  if (rail.length === 0) {
    return emptyBase('', 'SNAP BLOCKS TO RAIL', 'Empty rail');
  }

  const expression = formatExpression(rail);
  const flapExpr = formatFlapExpression(rail);

  if (rail[0].kind !== 'block') {
    return emptyBase(expression, `${flapExpr} -> ERR`, 'Expression must start with a block');
  }

  if (rail[rail.length - 1].kind !== 'block') {
    return emptyBase(expression, `${flapExpr} -> ...`, 'Trailing operator on rail');
  }

  for (let i = 0; i < rail.length; i += 1) {
    const expectedKind = i % 2 === 0 ? 'block' : 'op';
    if (rail[i].kind !== expectedKind) {
      return emptyBase(expression, `${flapExpr} -> ERR`, 'Invalid token sequence');
    }
  }

  // Pass 1: Collapse multiplication (`x`) first
  const values: number[] = [];
  const addSubOps: Array<'+' | '-'> = [];

  values.push((rail[0] as { kind: 'block'; block: SnapBlock }).block.value);
  for (let i = 1; i < rail.length; i += 2) {
    const op = (rail[i] as { kind: 'op'; op: RailOp }).op;
    const nextVal = (rail[i + 1] as { kind: 'block'; block: SnapBlock }).block.value;
    if (op === 'x') {
      values[values.length - 1] = values[values.length - 1] * nextVal;
    } else {
      addSubOps.push(op);
      values.push(nextVal);
    }
  }

  // Pass 2: Evaluate `+` and `-` left-to-right
  let result = values[0];
  for (let i = 0; i < addSubOps.length; i += 1) {
    if (addSubOps[i] === '+') {
      result += values[i + 1];
    } else {
      result -= values[i + 1];
    }
  }

  if (result < 0) {
    return emptyBase(
      expression,
      `${flapExpr} = ERR (NEG)`,
      'Result cannot be negative'
    );
  }

  const hasTenForge = detectTenForge(rail, result);
  const tenForgeBonus = hasTenForge ? 2 : 0;
  const isBullseye = result === targetGap;
  const bullseyeBonus = isBullseye ? 2 : 0;
  const overshoot = Math.max(0, result - targetGap);
  const abacusBonus = Math.max(0, Math.floor(abacusMultiplier) - 1);

  const damagePreview =
    result > 0
      ? Math.max(1, result - targetArmor + bullseyeBonus + tenForgeBonus + abacusBonus)
      : 0;

  const willExactTenCapture =
    isWild &&
    captureMode === 'exact_ten' &&
    (exactMultipleOfTen ? result > 0 && result % 10 === 0 : result === 10);
  const willExactZeroCapture =
    isWild && !willExactTenCapture && targetStability > 0 && damagePreview === targetStability;
  const willTriggerMercyRemainder =
    isWild && !willExactTenCapture && targetStability > 0 && damagePreview > targetStability;

  let statusTag: string;
  if (willExactZeroCapture) {
    statusTag = 'EXACT ZERO!';
  } else if (willExactTenCapture) {
    statusTag = 'EXACT TEN!';
  } else if (isBullseye && hasTenForge) {
    statusTag = 'TEN-FORGE BULLSEYE!';
  } else if (isBullseye) {
    statusTag = 'BULLSEYE!';
  } else if (hasTenForge) {
    statusTag = 'TEN-FORGE!';
  } else if (willTriggerMercyRemainder) {
    statusTag = 'OVERSHOOT (1 REM)';
  } else {
    statusTag = `DMG ${pad2(damagePreview)}`;
  }

  const displayFlap = `${flapExpr} = ${pad2(result)} -> ${statusTag}`;

  return {
    expression,
    displayFlap,
    result,
    valid: true,
    errorReason: null,
    hasTenForge,
    tenForgeBonus,
    gap: targetGap,
    isBullseye,
    overshoot,
    damagePreview,
    willExactZeroCapture,
    willExactTenCapture,
    willTriggerMercyRemainder,
  };
}

/**
 * Validates `1 <= leftPart <= value - 1` and decomposes a block value into two clean parts.
 */
export function splitBlockValue(value: number, leftPart: number): [number, number] {
  if (!Number.isInteger(value) || value < 2) {
    throw new Error(`Block value ${value} cannot be split (must be an integer >= 2).`);
  }
  if (!Number.isInteger(leftPart) || leftPart < 1 || leftPart > value - 1) {
    throw new Error(
      `Invalid split part ${leftPart} for block [${value}]; must be between 1 and ${value - 1}.`
    );
  }
  return [leftPart, value - leftPart];
}

function findTenPairIndices(blocks: SnapBlock[]): [number, number] | null {
  for (let i = 0; i < blocks.length; i += 1) {
    const a = blocks[i];
    if (a.isTenRod || a.value >= 10 || a.value <= 0) continue;
    for (let j = i + 1; j < blocks.length; j += 1) {
      const b = blocks[j];
      if (b.isTenRod || b.value >= 10 || b.value <= 0) continue;
      if (a.value + b.value === 10) {
        return [i, j];
      }
    }
  }
  return null;
}

export function canFuseTenInHand(hand: SnapBlock[]): boolean {
  return findTenPairIndices(hand) !== null;
}

export interface FuseTenHandResult {
  fused: boolean;
  hand: SnapBlock[];
  rod: SnapBlock | null;
  consumedPair: [SnapBlock, SnapBlock] | null;
}

export function fuseTenInHand(hand: SnapBlock[]): FuseTenHandResult {
  const pair = findTenPairIndices(hand);
  if (!pair) {
    return {
      fused: false,
      hand: [...hand],
      rod: null,
      consumedPair: null,
    };
  }

  const [firstIdx, secondIdx] = pair;
  const first = hand[firstIdx];
  const second = hand[secondIdx];
  const rod: SnapBlock = {
    id: `ten-rod-${nextFusedRodCounter++}`,
    value: 10,
    isTenRod: true,
  };

  const nextHand: SnapBlock[] = [];
  for (let i = 0; i < hand.length; i += 1) {
    if (i === firstIdx) {
      nextHand.push(rod);
    } else if (i !== secondIdx) {
      nextHand.push(hand[i]);
    }
  }

  return {
    fused: true,
    hand: nextHand,
    rod,
    consumedPair: [first, second],
  };
}

export interface FuseTenRailResult {
  fused: boolean;
  rail: RailToken[];
  rod: SnapBlock | null;
}

/**
 * Welds an adjacent Make-10 pair joined by `+` on the rail into a golden `[10]` Ten-Rod.
 */
export function fuseTenOnRail(rail: RailToken[]): FuseTenRailResult {
  for (let i = 0; i + 2 < rail.length; i += 2) {
    const left = rail[i];
    const mid = rail[i + 1];
    const right = rail[i + 2];
    if (
      left.kind === 'block' &&
      mid.kind === 'op' &&
      mid.op === '+' &&
      right.kind === 'block' &&
      !left.block.isTenRod &&
      !right.block.isTenRod &&
      left.block.value + right.block.value === 10
    ) {
      const rod: SnapBlock = {
        id: `ten-rod-${nextFusedRodCounter++}`,
        value: 10,
        isTenRod: true,
      };
      const nextRail: RailToken[] = [
        ...rail.slice(0, i),
        { kind: 'block', block: rod },
        ...rail.slice(i + 3),
      ];
      return { fused: true, rail: nextRail, rod };
    }
  }

  return { fused: false, rail: [...rail], rod: null };
}
