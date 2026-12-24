import type {
  BlockSticker,
  FolioEntry,
  GradeLevel,
  SquadFigura,
  TargetFact,
  TenfoldSaveData,
} from '../contracts/tenfold.types.ts';
import { normalizeGradeLevel } from '../engine/progression/GradeDifficulty.ts';

export const TENFOLD_SAVE_DB_NAME = 'tenfold_save_v1';
export const TENFOLD_SAVE_STORE_NAME = 'saves';
export const TENFOLD_SAVE_KEY = 'primary';
export const TENFOLD_EXPORT_SCHEMA = 'tenfold_save_v1';

const VALID_FAMILIES = new Set(['ORIGAMI', 'TANGRAM', 'DOMINO', 'METROLOG', 'TEN-BLOCK']);
const VALID_STICKERS = new Set<BlockSticker>(['doubler', 'even_polish', 'ten_magnet']);
const VALID_OPS = new Set<TargetFact['op']>(['add', 'sub', 'mul']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function cloneSave(save: TenfoldSaveData): TenfoldSaveData {
  return JSON.parse(JSON.stringify(save)) as TenfoldSaveData;
}

function sanitizeStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

function sanitizeStickers(value: unknown, fallback: BlockSticker[]): BlockSticker[] {
  if (!Array.isArray(value)) return [...fallback];
  return value.filter(
    (item): item is BlockSticker =>
      typeof item === 'string' && VALID_STICKERS.has(item as BlockSticker)
  );
}

function sanitizeTargetFacts(value: unknown, fallback: TargetFact[]): TargetFact[] {
  if (!Array.isArray(value)) return [...fallback];
  const result: TargetFact[] = [];
  for (const raw of value) {
    if (!isPlainObject(raw)) continue;
    const op = raw.op;
    const a = raw.a;
    const b = raw.b;
    if (
      typeof op === 'string' &&
      VALID_OPS.has(op as TargetFact['op']) &&
      typeof a === 'number' &&
      Number.isFinite(a) &&
      a >= 0 &&
      a <= 100 &&
      typeof b === 'number' &&
      Number.isFinite(b) &&
      b >= 0 &&
      b <= 100
    ) {
      const fact: TargetFact = { op: op as TargetFact['op'], a, b };
      if (typeof raw.weight === 'number' && Number.isFinite(raw.weight) && raw.weight > 0) {
        fact.weight = raw.weight;
      }
      result.push(fact);
    }
  }
  return result;
}

function sanitizeSquad(value: unknown, fallback: SquadFigura[]): SquadFigura[] {
  if (!Array.isArray(value)) return cloneSave({ squad: fallback } as TenfoldSaveData).squad;
  const result: SquadFigura[] = [];
  for (const item of value) {
    if (!isPlainObject(item)) continue;
    if (
      typeof item.instanceId !== 'string' ||
      typeof item.blueprintId !== 'string' ||
      typeof item.name !== 'string'
    ) {
      continue;
    }
    const maxHp = isFiniteNonNegative(item.maxHp) && item.maxHp > 0 ? item.maxHp : 14;
    const hp = isFiniteNonNegative(item.hp) ? Math.min(item.hp, maxHp) : maxHp;
    const armor = isFiniteNonNegative(item.armor) ? item.armor : 0;
    const family =
      typeof item.family === 'string' && VALID_FAMILIES.has(item.family)
        ? (item.family as SquadFigura['family'])
        : 'ORIGAMI';
    result.push({
      instanceId: item.instanceId,
      blueprintId: item.blueprintId,
      name: item.name,
      family,
      hp,
      maxHp,
      armor,
      isFoil: Boolean(item.isFoil),
      stickers: sanitizeStickers(item.stickers, []),
    });
  }
  return result;
}

function sanitizeFolio(
  value: unknown,
  fallback: Record<string, FolioEntry>
): Record<string, FolioEntry> {
  const merged: Record<string, FolioEntry> = {};
  for (const [id, entry] of Object.entries(fallback)) {
    merged[id] = { ...entry };
  }
  if (!isPlainObject(value)) return merged;

  for (const [id, rawEntry] of Object.entries(value)) {
    if (!isPlainObject(rawEntry)) continue;
    const blueprintId =
      typeof rawEntry.blueprintId === 'string' && rawEntry.blueprintId.length > 0
        ? rawEntry.blueprintId
        : id;
    merged[id] = {
      blueprintId,
      captured: Boolean(rawEntry.captured),
      foil: Boolean(rawEntry.foil),
      captureCount: isFiniteNonNegative(rawEntry.captureCount) ? rawEntry.captureCount : 0,
      bestPrecision: isFiniteNonNegative(rawEntry.bestPrecision) ? rawEntry.bestPrecision : 0,
      unlockedAt: isFiniteNonNegative(rawEntry.unlockedAt) ? rawEntry.unlockedAt : 0,
    };
  }
  return merged;
}

function mergeSaveWithDefaults(
  raw: unknown,
  fallbackFactory: () => TenfoldSaveData
): TenfoldSaveData {
  const base = cloneSave(fallbackFactory());
  if (!isPlainObject(raw)) {
    return base;
  }

  const rawInventory = isPlainObject(raw.inventory) ? raw.inventory : {};
  const rawStats = isPlainObject(raw.stats) ? raw.stats : {};

  return {
    version: 1,
    savedAt: isFiniteNonNegative(raw.savedAt) ? raw.savedAt : base.savedAt,
    stamps: isFiniteNonNegative(raw.stamps) ? raw.stamps : base.stamps,
    activeZoneId:
      typeof raw.activeZoneId === 'string' && raw.activeZoneId.length > 0
        ? raw.activeZoneId
        : base.activeZoneId,
    cozyMode: typeof raw.cozyMode === 'boolean' ? raw.cozyMode : base.cozyMode,
    gradeLevel:
      typeof raw.gradeLevel === 'number' && Number.isFinite(raw.gradeLevel)
        ? normalizeGradeLevel(raw.gradeLevel)
        : (base.gradeLevel as GradeLevel),
    unlockedZones: sanitizeStringArray(raw.unlockedZones, base.unlockedZones),
    unlockedBridges: sanitizeStringArray(raw.unlockedBridges, base.unlockedBridges),
    squad: Array.isArray(raw.squad) ? sanitizeSquad(raw.squad, base.squad) : base.squad,
    unitMiteCount: isFiniteNonNegative(raw.unitMiteCount)
      ? raw.unitMiteCount
      : base.unitMiteCount,
    folio: sanitizeFolio(raw.folio, base.folio),
    inventory: {
      tapePatches: isFiniteNonNegative(rawInventory.tapePatches)
        ? rawInventory.tapePatches
        : base.inventory.tapePatches,
      foilCompasses: isFiniteNonNegative(rawInventory.foilCompasses)
        ? rawInventory.foilCompasses
        : base.inventory.foilCompasses,
      stickers: sanitizeStickers(rawInventory.stickers, base.inventory.stickers),
      outfits: sanitizeStringArray(rawInventory.outfits, base.inventory.outfits),
      equippedOutfit:
        typeof rawInventory.equippedOutfit === 'string' && rawInventory.equippedOutfit.length > 0
          ? rawInventory.equippedOutfit
          : base.inventory.equippedOutfit,
    },
    missedFacts: sanitizeTargetFacts(raw.missedFacts, base.missedFacts),
    stats: {
      totalBattles: isFiniteNonNegative(rawStats.totalBattles)
        ? rawStats.totalBattles
        : base.stats.totalBattles,
      exactZeroCaptures: isFiniteNonNegative(rawStats.exactZeroCaptures)
        ? rawStats.exactZeroCaptures
        : base.stats.exactZeroCaptures,
      exactZeroStreak: isFiniteNonNegative(rawStats.exactZeroStreak)
        ? rawStats.exactZeroStreak
        : base.stats.exactZeroStreak,
      bestExactZeroStreak: isFiniteNonNegative(rawStats.bestExactZeroStreak)
        ? rawStats.bestExactZeroStreak
        : base.stats.bestExactZeroStreak,
      base10Fusions: isFiniteNonNegative(rawStats.base10Fusions)
        ? rawStats.base10Fusions
        : base.stats.base10Fusions,
      zonesCleared: sanitizeStringArray(rawStats.zonesCleared, base.stats.zonesCleared),
      draftsCompleted: isFiniteNonNegative(rawStats.draftsCompleted)
        ? rawStats.draftsCompleted
        : base.stats.draftsCompleted,
    },
  };
}

export class IndexedDbStore {
  private readonly dbName: string;
  private readonly storeName: string;
  private readonly saveKey: string;
  private memoryFallback: TenfoldSaveData | null = null;

  constructor(
    dbName: string = TENFOLD_SAVE_DB_NAME,
    storeName: string = TENFOLD_SAVE_STORE_NAME,
    saveKey: string = TENFOLD_SAVE_KEY
  ) {
    this.dbName = dbName;
    this.storeName = storeName;
    this.saveKey = saveKey;
  }

  private getIndexedDb(): IDBFactory | null {
    try {
      if (typeof indexedDB === 'undefined' || indexedDB === null) {
        return null;
      }
      return indexedDB;
    } catch {
      return null;
    }
  }

  private openDatabase(): Promise<IDBDatabase | null> {
    const idb = this.getIndexedDb();
    if (!idb) return Promise.resolve(null);

    return new Promise((resolve) => {
      try {
        const request = idb.open(this.dbName, 1);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName);
          }
        };

        request.onsuccess = () => {
          resolve(request.result);
        };

        request.onerror = () => {
          resolve(null);
        };

        request.onblocked = () => {
          resolve(null);
        };
      } catch {
        resolve(null);
      }
    });
  }

  private async readRaw(): Promise<unknown> {
    const db = await this.openDatabase();
    if (!db) {
      return this.memoryFallback ? cloneSave(this.memoryFallback) : null;
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readonly');
        const store = tx.objectStore(this.storeName);
        const req = store.get(this.saveKey);
        let result: unknown = null;

        req.onsuccess = () => {
          result = req.result ?? null;
        };

        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };

        tx.onerror = () => {
          db.close();
          resolve(this.memoryFallback ? cloneSave(this.memoryFallback) : null);
        };

        tx.onabort = () => {
          db.close();
          resolve(this.memoryFallback ? cloneSave(this.memoryFallback) : null);
        };
      } catch {
        db.close();
        resolve(this.memoryFallback ? cloneSave(this.memoryFallback) : null);
      }
    });
  }

  private async writeRaw(save: TenfoldSaveData): Promise<void> {
    const snapshot = cloneSave(save);
    this.memoryFallback = snapshot;

    const db = await this.openDatabase();
    if (!db) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        store.put(snapshot, this.saveKey);

        tx.oncomplete = () => {
          db.close();
          resolve();
        };

        tx.onerror = () => {
          db.close();
          resolve();
        };

        tx.onabort = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  }

  async loadSave(fallbackFactory: () => TenfoldSaveData): Promise<TenfoldSaveData> {
    const raw = await this.readRaw();
    if (raw === null || raw === undefined) {
      const fresh = cloneSave(fallbackFactory());
      this.memoryFallback = cloneSave(fresh);
      return fresh;
    }
    const merged = mergeSaveWithDefaults(raw, fallbackFactory);
    this.memoryFallback = cloneSave(merged);
    return merged;
  }

  async saveGame(save: TenfoldSaveData): Promise<void> {
    const now = Date.now();
    save.savedAt = now;
    const toPersist: TenfoldSaveData = {
      ...save,
      savedAt: now,
    };
    await this.writeRaw(toPersist);
  }

  async resetSave(fallbackFactory: () => TenfoldSaveData): Promise<TenfoldSaveData> {
    const fresh = cloneSave(fallbackFactory());
    fresh.savedAt = Date.now();
    await this.writeRaw(fresh);
    return cloneSave(fresh);
  }

  exportSaveJson(save: TenfoldSaveData): string {
    const portable = {
      schema: TENFOLD_EXPORT_SCHEMA,
      exportedAt: Date.now(),
      ...cloneSave(save),
    };
    return JSON.stringify(portable, null, 2);
  }

  importSaveJson(rawJson: string, fallbackFactory: () => TenfoldSaveData): TenfoldSaveData {
    if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
      throw new Error('Invalid save JSON: input must be a non-empty JSON string.');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'malformed JSON';
      throw new Error(`Invalid save JSON syntax: ${detail}`);
    }

    if (!isPlainObject(parsed)) {
      throw new Error('Invalid save payload: root JSON value must be an object.');
    }

    if (parsed.schema !== undefined && parsed.schema !== TENFOLD_EXPORT_SCHEMA) {
      throw new Error(
        `Unsupported save schema "${String(parsed.schema)}"; expected "${TENFOLD_EXPORT_SCHEMA}".`
      );
    }

    const payload: unknown =
      parsed.schema === TENFOLD_EXPORT_SCHEMA && isPlainObject(parsed.data)
        ? parsed.data
        : parsed;

    if (!isPlainObject(payload)) {
      throw new Error('Invalid save payload: save data must be an object.');
    }

    if (payload.version !== 1) {
      throw new Error(`Invalid save version "${String(payload.version)}"; expected version 1.`);
    }

    if (!isFiniteNonNegative(payload.stamps)) {
      throw new Error('Invalid save payload: "stamps" must be a finite non-negative number.');
    }

    if (!Array.isArray(payload.squad)) {
      throw new Error('Invalid save payload: "squad" must be an array.');
    }

    for (let i = 0; i < payload.squad.length; i += 1) {
      const member = payload.squad[i];
      if (
        !isPlainObject(member) ||
        typeof member.instanceId !== 'string' ||
        typeof member.blueprintId !== 'string' ||
        typeof member.name !== 'string'
      ) {
        throw new Error(
          `Invalid save payload: "squad[${i}]" must include string instanceId, blueprintId, and name.`
        );
      }
    }

    if (!isPlainObject(payload.folio)) {
      throw new Error('Invalid save payload: "folio" must be a plain object.');
    }

    for (const [folioKey, entry] of Object.entries(payload.folio)) {
      if (!isPlainObject(entry)) {
        throw new Error(`Invalid save payload: folio entry "${folioKey}" must be an object.`);
      }
    }

    return mergeSaveWithDefaults(payload, fallbackFactory);
  }
}
