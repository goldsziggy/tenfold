import type {
  DraftClassId,
  DraftRunState,
  FiguraBlueprint,
  FiguraFamily,
  FolioEntry,
  GradeLevel,
  JsonRpcRequest,
  JsonRpcResponse,
  MathSkillTag,
  TargetFact,
  TenfoldAPIContract,
  TenfoldSnapshot,
} from '../contracts/tenfold.types.ts';
import { FIGURA_BLUEPRINTS } from '../data/zone1.manifest.ts';
import { getGradeProfile, normalizeGradeLevel } from '../engine/progression/GradeDifficulty.ts';

export const TENFOLD_API_VERSION = '1.0.0';

const JSON_RPC_INVALID_REQUEST = -32600;
const JSON_RPC_METHOD_NOT_FOUND = -32601;
const JSON_RPC_INVALID_PARAMS = -32602;
const JSON_RPC_INTERNAL_ERROR = -32603;

const VALID_OPS = new Set<TargetFact['op']>(['add', 'sub', 'mul']);

const VALID_FAMILIES = new Set<FiguraFamily>([
  'ORIGAMI',
  'TANGRAM',
  'DOMINO',
  'METROLOG',
  'TEN-BLOCK',
]);

const VALID_SKILLS = new Set<MathSkillTag>([
  'subitize',
  'bonds_to_10',
  'even_odd',
  'gap_counting',
  'place_value',
  'bridging_10',
  'subtraction_diff',
  'unbundling',
  'arrays',
  'clock_coins',
  'unit_fractions',
]);

const VALID_DRAFT_CLASSES = new Set<DraftClassId>([
  'origami_folder',
  'tangram_geometer',
  'base10_engineer',
  'chrono_watchmaker',
]);

export interface CustomDraftOptions {
  zone?: string;
  targetSkill?: MathSkillTag | 'mixed';
  cozyMode?: boolean;
  classId?: DraftClassId;
  gradeLevel?: GradeLevel;
}

export interface BlueprintQueryFilter {
  family?: FiguraFamily;
  mathSkill?: MathSkillTag;
  capturedOnly?: boolean;
}

export interface TenfoldApiHooks {
  getSnapshot: () => TenfoldSnapshot;
  getTacticalGap: () => ReturnType<TenfoldAPIContract['board']['getTacticalGap']>;
  getFolio: () => Record<string, FolioEntry>;
  onQueueTargetFacts?: (facts: TargetFact[]) => void;
  getQueuedFacts?: () => TargetFact[];
  startCustomDraft: (opts: CustomDraftOptions) => DraftRunState;
  getGradeLevel?: () => GradeLevel;
  setGradeLevel?: (gradeLevel: GradeLevel) => void;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeTargetFact(raw: unknown): TargetFact | null {
  if (!isPlainObject(raw)) return null;
  const { op, a, b, weight } = raw;
  if (typeof op !== 'string' || !VALID_OPS.has(op as TargetFact['op'])) {
    return null;
  }
  if (typeof a !== 'number' || !Number.isFinite(a) || a < 0 || a > 100) {
    return null;
  }
  if (typeof b !== 'number' || !Number.isFinite(b) || b < 0 || b > 100) {
    return null;
  }

  const fact: TargetFact = {
    op: op as TargetFact['op'],
    a,
    b,
  };

  if (typeof weight === 'number' && Number.isFinite(weight) && weight > 0) {
    fact.weight = Math.min(100, weight);
  }

  return fact;
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message },
  };
}

function rpcSuccess(id: string | number | null, result: unknown): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    result,
  };
}

export function createTenfoldAPI(hooks: TenfoldApiHooks): TenfoldAPIContract {
  const internalQueue: TargetFact[] = [];
  let internalGradeLevel: GradeLevel = 1;

  const getGradeLevel = (): GradeLevel =>
    hooks.getGradeLevel ? hooks.getGradeLevel() : internalGradeLevel;

  const setGradeLevel = (
    rawGrade: number
  ): { gradeLevel: GradeLevel; label: string; arrayUnlocked: boolean } => {
    const normalized = normalizeGradeLevel(rawGrade);
    internalGradeLevel = normalized;
    if (hooks.setGradeLevel) {
      hooks.setGradeLevel(normalized);
    }
    const profile = getGradeProfile(normalized);
    return {
      gradeLevel: profile.gradeLevel,
      label: profile.label,
      arrayUnlocked: profile.arrayUnlocked,
    };
  };

  const getQueuedFacts = (): TargetFact[] => {
    const source = hooks.getQueuedFacts ? hooks.getQueuedFacts() : internalQueue;
    return source.map((fact) => ({ ...fact }));
  };

  const queueTargetFacts = (facts: TargetFact[]): { queued: number; totalQueue: number } => {
    if (!Array.isArray(facts)) {
      return { queued: 0, totalQueue: getQueuedFacts().length };
    }

    const sanitized: TargetFact[] = [];
    for (const candidate of facts) {
      const clean = sanitizeTargetFact(candidate);
      if (clean) {
        sanitized.push(clean);
      }
    }

    if (sanitized.length > 0) {
      if (hooks.onQueueTargetFacts) {
        hooks.onQueueTargetFacts(sanitized.map((fact) => ({ ...fact })));
      }
      if (!hooks.getQueuedFacts) {
        internalQueue.push(...sanitized);
      }
    }

    return {
      queued: sanitized.length,
      totalQueue: getQueuedFacts().length,
    };
  };

  const queryBlueprints = (
    filter?: BlueprintQueryFilter
  ): Array<FiguraBlueprint & { captured: boolean; foil: boolean }> => {
    const folio = hooks.getFolio();
    const joined = FIGURA_BLUEPRINTS.map((bp) => {
      const entry = folio[bp.id];
      return {
        ...bp,
        captured: Boolean(entry?.captured),
        foil: Boolean(entry?.foil),
      };
    });

    if (!filter) return joined;

    return joined.filter((bp) => {
      if (filter.family !== undefined && bp.family !== filter.family) {
        return false;
      }
      if (filter.mathSkill !== undefined && bp.mathSkill !== filter.mathSkill) {
        return false;
      }
      if (filter.capturedOnly && !bp.captured) {
        return false;
      }
      return true;
    });
  };

  const api: TenfoldAPIContract = {
    version: TENFOLD_API_VERSION,
    state: {
      getSnapshot: () => hooks.getSnapshot(),
    },
    board: {
      getTacticalGap: () => hooks.getTacticalGap(),
    },
    blocks: {
      queueTargetFacts,
      getQueuedFacts,
    },
    folio: {
      queryBlueprints,
    },
    run: {
      startCustomDraft: (opts) => hooks.startCustomDraft(opts ?? {}),
    },
    settings: {
      getGradeLevel,
      setGradeLevel,
    },
    rpc: (request: JsonRpcRequest): JsonRpcResponse => {
      if (!isPlainObject(request)) {
        return rpcError(null, JSON_RPC_INVALID_REQUEST, 'Invalid Request: expected JSON-RPC object.');
      }

      const rawId = (request as Record<string, unknown>).id;
      const hasValidId =
        rawId === undefined ||
        rawId === null ||
        typeof rawId === 'string' ||
        (typeof rawId === 'number' && Number.isFinite(rawId));
      const id: string | number | null =
        hasValidId && rawId !== undefined ? (rawId as string | number | null) : null;

      if (
        request.jsonrpc !== '2.0' ||
        typeof request.method !== 'string' ||
        request.method.trim().length === 0 ||
        !hasValidId
      ) {
        return rpcError(
          id,
          JSON_RPC_INVALID_REQUEST,
          'Invalid Request: jsonrpc must be "2.0" and method must be a non-empty string.'
        );
      }

      const rawParams = (request as Record<string, unknown>).params;
      if (rawParams !== undefined && !isPlainObject(rawParams)) {
        return rpcError(id, JSON_RPC_INVALID_PARAMS, 'Invalid params: params must be an object.');
      }
      const params: Record<string, unknown> = rawParams ?? {};

      try {
        switch (request.method) {
          case 'state.getSnapshot':
            return rpcSuccess(id, api.state.getSnapshot());

          case 'board.getTacticalGap':
            return rpcSuccess(id, api.board.getTacticalGap());

          case 'blocks.queueTargetFacts': {
            if (!Array.isArray(params.facts)) {
              return rpcError(
                id,
                JSON_RPC_INVALID_PARAMS,
                'Invalid params: "facts" must be an array of TargetFact objects.'
              );
            }
            return rpcSuccess(id, api.blocks.queueTargetFacts(params.facts as TargetFact[]));
          }

          case 'blocks.getQueuedFacts':
            return rpcSuccess(id, api.blocks.getQueuedFacts());

          case 'folio.queryBlueprints': {
            const filter: BlueprintQueryFilter = {};
            if (params.family !== undefined) {
              if (
                typeof params.family !== 'string' ||
                !VALID_FAMILIES.has(params.family as FiguraFamily)
              ) {
                return rpcError(
                  id,
                  JSON_RPC_INVALID_PARAMS,
                  `Invalid params: unknown family "${String(params.family)}".`
                );
              }
              filter.family = params.family as FiguraFamily;
            }
            if (params.mathSkill !== undefined) {
              if (
                typeof params.mathSkill !== 'string' ||
                !VALID_SKILLS.has(params.mathSkill as MathSkillTag)
              ) {
                return rpcError(
                  id,
                  JSON_RPC_INVALID_PARAMS,
                  `Invalid params: unknown mathSkill "${String(params.mathSkill)}".`
                );
              }
              filter.mathSkill = params.mathSkill as MathSkillTag;
            }
            if (params.capturedOnly !== undefined) {
              if (typeof params.capturedOnly !== 'boolean') {
                return rpcError(
                  id,
                  JSON_RPC_INVALID_PARAMS,
                  'Invalid params: "capturedOnly" must be a boolean.'
                );
              }
              filter.capturedOnly = params.capturedOnly;
            }
            return rpcSuccess(id, api.folio.queryBlueprints(filter));
          }

          case 'run.startCustomDraft': {
            const opts: CustomDraftOptions = {};
            if (params.zone !== undefined) {
              if (typeof params.zone !== 'string' || params.zone.trim().length === 0) {
                return rpcError(
                  id,
                  JSON_RPC_INVALID_PARAMS,
                  'Invalid params: "zone" must be a non-empty string.'
                );
              }
              opts.zone = params.zone;
            }
            if (params.targetSkill !== undefined) {
              if (
                params.targetSkill !== 'mixed' &&
                (typeof params.targetSkill !== 'string' ||
                  !VALID_SKILLS.has(params.targetSkill as MathSkillTag))
              ) {
                return rpcError(
                  id,
                  JSON_RPC_INVALID_PARAMS,
                  `Invalid params: unknown targetSkill "${String(params.targetSkill)}".`
                );
              }
              opts.targetSkill = params.targetSkill as MathSkillTag | 'mixed';
            }
            if (params.cozyMode !== undefined) {
              if (typeof params.cozyMode !== 'boolean') {
                return rpcError(
                  id,
                  JSON_RPC_INVALID_PARAMS,
                  'Invalid params: "cozyMode" must be a boolean.'
                );
              }
              opts.cozyMode = params.cozyMode;
            }
            if (params.classId !== undefined) {
              if (
                typeof params.classId !== 'string' ||
                !VALID_DRAFT_CLASSES.has(params.classId as DraftClassId)
              ) {
                return rpcError(
                  id,
                  JSON_RPC_INVALID_PARAMS,
                  `Invalid params: unknown classId "${String(params.classId)}".`
                );
              }
              opts.classId = params.classId as DraftClassId;
            }
            if (params.gradeLevel !== undefined) {
              if (typeof params.gradeLevel !== 'number' || !Number.isFinite(params.gradeLevel)) {
                return rpcError(
                  id,
                  JSON_RPC_INVALID_PARAMS,
                  'Invalid params: "gradeLevel" must be a finite number between 1 and 3.'
                );
              }
              opts.gradeLevel = normalizeGradeLevel(params.gradeLevel);
            }
            return rpcSuccess(id, api.run.startCustomDraft(opts));
          }

          case 'settings.getGradeLevel':
            return rpcSuccess(id, getGradeProfile(api.settings.getGradeLevel()));

          case 'settings.setGradeLevel': {
            if (typeof params.gradeLevel !== 'number' || !Number.isFinite(params.gradeLevel)) {
              return rpcError(
                id,
                JSON_RPC_INVALID_PARAMS,
                'Invalid params: "gradeLevel" must be a finite number between 1 and 3.'
              );
            }
            return rpcSuccess(id, api.settings.setGradeLevel(params.gradeLevel));
          }

          default:
            return rpcError(
              id,
              JSON_RPC_METHOD_NOT_FOUND,
              `Method not found: "${request.method}".`
            );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal RPC error';
        return rpcError(id, JSON_RPC_INTERNAL_ERROR, message);
      }
    },
  };

  return api;
}

export function installTenfoldAPI(hooks: TenfoldApiHooks): TenfoldAPIContract {
  const api = createTenfoldAPI(hooks);
  if (typeof window !== 'undefined' && window !== null) {
    window.TenfoldAPI = api;
  }
  return api;
}
