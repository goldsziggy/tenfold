import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type {
  DraftRunState,
  FolioEntry,
  JsonRpcRequest,
  TargetFact,
  TenfoldSaveData,
  TenfoldSnapshot,
  VisualTheme,
} from '../../src/contracts/tenfold.types.ts';
import { FIGURA_BLUEPRINTS } from '../../src/data/zone1.manifest.ts';
import {
  IndexedDbStore,
  TENFOLD_EXPORT_SCHEMA,
  TENFOLD_SAVE_DB_NAME,
  TENFOLD_SAVE_KEY,
  TENFOLD_SAVE_STORE_NAME,
} from '../../src/persistence/IndexedDbStore.ts';
import { TenfoldHostBus } from '../../src/bridge/TenfoldHost.ts';
import {
  createTenfoldAPI,
  installTenfoldAPI,
  TENFOLD_API_VERSION,
} from '../../src/bridge/TenfoldAPI.ts';
import {
  applyVisualTheme,
  getDeskMatColor,
  parseVisualTheme,
} from '../../src/bridge/ThemeHarmonizer.ts';

function createDefaultSave(): TenfoldSaveData {
  return {
    version: 1,
    savedAt: 1000,
    stamps: 10,
    activeZoneId: 'zone-1',
    cozyMode: false,
    gradeLevel: 1,
    unlockedZones: ['zone-1'],
    unlockedBridges: [],
    squad: [
      {
        instanceId: 'sq-flapkit-1',
        blueprintId: 'flapkit',
        name: 'Flapkit',
        family: 'ORIGAMI',
        hp: 14,
        maxHp: 14,
        armor: 0,
        isFoil: false,
        stickers: [],
      },
    ],
    unitMiteCount: 0,
    folio: {
      flapkit: {
        blueprintId: 'flapkit',
        captured: true,
        foil: false,
        captureCount: 1,
        bestPrecision: 100,
        unlockedAt: 1000,
      },
    },
    inventory: {
      tapePatches: 1,
      foilCompasses: 0,
      stickers: [],
      outfits: ['standard_apron'],
      equippedOutfit: 'standard_apron',
    },
    missedFacts: [],
    stats: {
      totalBattles: 0,
      exactZeroCaptures: 0,
      exactZeroStreak: 0,
      bestExactZeroStreak: 0,
      base10Fusions: 0,
      zonesCleared: [],
      draftsCompleted: 0,
    },
  };
}

describe('IndexedDbStore', () => {
  it('saves, reloads across store instances, and updates savedAt', async () => {
    const storeA = new IndexedDbStore(TENFOLD_SAVE_DB_NAME, TENFOLD_SAVE_STORE_NAME, TENFOLD_SAVE_KEY);
    await storeA.resetSave(createDefaultSave);

    const loaded = await storeA.loadSave(createDefaultSave);
    expect(loaded.stamps).toBe(10);
    expect(loaded.squad).toHaveLength(1);

    loaded.stamps = 42;
    loaded.unitMiteCount = 7;
    loaded.cozyMode = true;
    loaded.folio.pipcub = {
      blueprintId: 'pipcub',
      captured: true,
      foil: true,
      captureCount: 2,
      bestPrecision: 100,
      unlockedAt: 2000,
    };

    const beforeSave = Date.now();
    await storeA.saveGame(loaded);
    expect(loaded.savedAt).toBeGreaterThanOrEqual(beforeSave);

    const storeB = new IndexedDbStore(TENFOLD_SAVE_DB_NAME, TENFOLD_SAVE_STORE_NAME, TENFOLD_SAVE_KEY);
    const reloaded = await storeB.loadSave(createDefaultSave);
    expect(reloaded.stamps).toBe(42);
    expect(reloaded.unitMiteCount).toBe(7);
    expect(reloaded.cozyMode).toBe(true);
    expect(reloaded.folio.pipcub?.foil).toBe(true);
    expect(reloaded.savedAt).toBe(loaded.savedAt);
  });

  it('merges missing fields safely when loading a partial legacy save', async () => {
    const dbName = 'tenfold_legacy_upgrade_test';
    const store = new IndexedDbStore(dbName, TENFOLD_SAVE_STORE_NAME, TENFOLD_SAVE_KEY);

    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(TENFOLD_SAVE_STORE_NAME)) {
          req.result.createObjectStore(TENFOLD_SAVE_STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(TENFOLD_SAVE_STORE_NAME, 'readwrite');
        tx.objectStore(TENFOLD_SAVE_STORE_NAME).put(
          {
            version: 1,
            stamps: 88,
            squad: createDefaultSave().squad,
            folio: {
              triling: { blueprintId: 'triling', captured: true },
            },
            stats: { totalBattles: 5 },
          },
          TENFOLD_SAVE_KEY
        );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const upgraded = await store.loadSave(createDefaultSave);
    expect(upgraded.stamps).toBe(88);
    expect(upgraded.activeZoneId).toBe('zone-1');
    expect(upgraded.inventory.tapePatches).toBe(1);
    expect(upgraded.inventory.equippedOutfit).toBe('standard_apron');
    expect(upgraded.stats.totalBattles).toBe(5);
    expect(upgraded.stats.base10Fusions).toBe(0);
    expect(upgraded.folio.triling?.captured).toBe(true);
    expect(upgraded.folio.triling?.captureCount).toBe(0);
    expect(upgraded.folio.flapkit?.captured).toBe(true);
  });

  it('falls back gracefully to in-memory storage when indexedDB is unavailable', async () => {
    const originalIdb = globalThis.indexedDB;
    vi.stubGlobal('indexedDB', undefined);
    try {
      const store = new IndexedDbStore('tenfold_no_idb_test');
      const save = await store.loadSave(createDefaultSave);
      save.stamps = 19;
      await store.saveGame(save);

      const reloaded = await store.loadSave(createDefaultSave);
      expect(reloaded.stamps).toBe(19);

      const reset = await store.resetSave(createDefaultSave);
      expect(reset.stamps).toBe(10);
    } finally {
      vi.stubGlobal('indexedDB', originalIdb);
    }
  });

  it('exports portable JSON with schema tenfold_save_v1 and re-imports cleanly', () => {
    const store = new IndexedDbStore();
    const save = createDefaultSave();
    save.stamps = 65;
    save.unitMiteCount = 10;

    const exported = store.exportSaveJson(save);
    expect(exported).toContain('\n');

    const parsed = JSON.parse(exported) as Record<string, unknown>;
    expect(parsed.schema).toBe(TENFOLD_EXPORT_SCHEMA);
    expect(parsed.version).toBe(1);
    expect(parsed.stamps).toBe(65);

    const imported = store.importSaveJson(exported, createDefaultSave);
    expect(imported.version).toBe(1);
    expect(imported.stamps).toBe(65);
    expect(imported.unitMiteCount).toBe(10);
    expect(imported.squad).toHaveLength(1);
    expect('schema' in imported).toBe(false);
  });

  it('rejects invalid import JSON payloads with descriptive errors', () => {
    const store = new IndexedDbStore();

    expect(() => store.importSaveJson('{bad json', createDefaultSave)).toThrow(/syntax/i);
    expect(() =>
      store.importSaveJson(
        JSON.stringify({ schema: 'wrong_schema', version: 1, stamps: 0, squad: [], folio: {} }),
        createDefaultSave
      )
    ).toThrow(/schema/i);
    expect(() =>
      store.importSaveJson(
        JSON.stringify({ schema: TENFOLD_EXPORT_SCHEMA, version: 2, stamps: 0, squad: [], folio: {} }),
        createDefaultSave
      )
    ).toThrow(/version/i);
    expect(() =>
      store.importSaveJson(
        JSON.stringify({ version: 1, stamps: -5, squad: [], folio: {} }),
        createDefaultSave
      )
    ).toThrow(/stamps/i);
    expect(() =>
      store.importSaveJson(
        JSON.stringify({ version: 1, stamps: 10, squad: 'not-an-array', folio: {} }),
        createDefaultSave
      )
    ).toThrow(/squad/i);
    expect(() =>
      store.importSaveJson(
        JSON.stringify({ version: 1, stamps: 10, squad: [{ instanceId: 'x' }], folio: {} }),
        createDefaultSave
      )
    ).toThrow(/squad\[0\]/i);
    expect(() =>
      store.importSaveJson(
        JSON.stringify({ version: 1, stamps: 10, squad: [], folio: null }),
        createDefaultSave
      )
    ).toThrow(/folio/i);
  });
});

describe('TenfoldHostBus', () => {
  it('emits neutral milestone events, notifies subscribers, and caps history at 100 entries', () => {
    const bus = new TenfoldHostBus();
    const received: string[] = [];
    const unsubscribe = bus.subscribe((evt) => {
      received.push(`${evt.event}:${evt.type}`);
    });

    const first = bus.emit('zone_cleared', { zoneId: 'zone-1', stars: 3 });
    expect(first.event).toBe('tenfold:milestone');
    expect(first.type).toBe('zone_cleared');
    expect(first.payload.zoneId).toBe('zone-1');

    bus.emit('exact_zero_streak', { streak: 4 });
    bus.emit('base10_fusion', { fusedTo: 'rodtower10' });
    bus.emit('session_summary', { battles: 3, exactZeroCaptures: 2 });

    expect(received).toEqual([
      'tenfold:milestone:zone_cleared',
      'tenfold:milestone:exact_zero_streak',
      'tenfold:milestone:base10_fusion',
      'tenfold:milestone:session_summary',
    ]);

    unsubscribe();
    for (let i = 0; i < 110; i += 1) {
      bus.emit('exact_zero_streak', { index: i });
    }

    expect(received).toHaveLength(4);
    const history = bus.getHistory();
    expect(history).toHaveLength(100);
    expect(history[0]?.payload.index).toBe(10);
    expect(history[99]?.payload.index).toBe(109);
  });

  it('posts milestones to window.parent in iframe mode and installs window.TenfoldHost', () => {
    const postMessage = vi.fn();
    const mockParent = { postMessage };
    const mockWindow: Record<string, unknown> = { parent: mockParent };
    vi.stubGlobal('window', mockWindow);

    try {
      const bus = new TenfoldHostBus().installOnWindow();
      expect(mockWindow.TenfoldHost).toBeDefined();

      const evt = bus.emit('base10_fusion', { count: 10 });
      expect(postMessage).toHaveBeenCalledTimes(1);
      expect(postMessage).toHaveBeenCalledWith(evt, '*');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('TenfoldAPI', () => {
  function createHarness() {
    const queuedFacts: TargetFact[] = [];
    const folio: Record<string, FolioEntry> = {
      flapkit: {
        blueprintId: 'flapkit',
        captured: true,
        foil: true,
        captureCount: 2,
        bestPrecision: 100,
        unlockedAt: 1000,
      },
      pipcub: {
        blueprintId: 'pipcub',
        captured: true,
        foil: false,
        captureCount: 1,
        bestPrecision: 95,
        unlockedAt: 1200,
      },
    };

    const startCustomDraft = vi.fn(
      (opts: {
        zone?: string;
        targetSkill?: string;
        cozyMode?: boolean;
        classId?: DraftRunState['classId'];
      }): DraftRunState => ({
        active: true,
        classId: opts.classId ?? 'origami_folder',
        zoneId: opts.zone ?? 'zone-1',
        targetSkill: (opts.targetSkill as DraftRunState['targetSkill']) ?? 'mixed',
        cozyMode: Boolean(opts.cozyMode),
        gradeLevel: 1,
        currentNodeIndex: 0,
        nodes: [],
        relics: ['Bone Folder Creaser'],
        draftSquadIds: ['flapkit'],
        completed: false,
      })
    );

    const snapshot: TenfoldSnapshot = {
      mode: 'battle',
      visualTheme: 'default',
      zoneId: 'zone-1',
      stamps: 25,
      cozyMode: false,
      gradeLevel: 1,
      folioCapturedCount: 2,
      folioTotalRoster: 150,
      unitMiteCount: 3,
      squad: createDefaultSave().squad,
      queuedFactsCount: 0,
      battle: {
        active: true,
        turn: 2,
        phase: 'player_input',
        playerCol: 2,
        targetCol: 7,
        gap: 5,
        targetStability: 6,
        targetArmor: 1,
        handValues: [2, 3, 5, 7],
        railExpression: '2 + 3',
        tenCharge: 1,
        abacusMultiplier: 1,
      },
      draft: null,
    };

    const api = createTenfoldAPI({
      getSnapshot: () => ({ ...snapshot, queuedFactsCount: queuedFacts.length }),
      getTacticalGap: () => ({
        active: true,
        playerCol: 2,
        targetCol: 7,
        gap: 5,
        targetName: 'Pipcub',
        targetStability: 6,
        targetArmor: 1,
        captureMode: 'exact_zero',
      }),
      getFolio: () => folio,
      onQueueTargetFacts: (facts) => {
        queuedFacts.push(...facts);
      },
      getQueuedFacts: () => queuedFacts,
      startCustomDraft,
    });

    return { api, queuedFacts, startCustomDraft };
  }

  it('supports direct API calls including fact sanitization and blueprint Folio joins', () => {
    const { api, startCustomDraft } = createHarness();
    expect(api.version).toBe(TENFOLD_API_VERSION);

    const snap = api.state.getSnapshot();
    expect(snap.mode).toBe('battle');
    expect(api.board.getTacticalGap().gap).toBe(5);

    const queuedRes = api.blocks.queueTargetFacts([
      { op: 'add', a: 4, b: 6, weight: 2 },
      { op: 'sub', a: 10, b: 3 },
      { op: 'mul', a: 3, b: 4 },
      { op: 'div' as TargetFact['op'], a: 8, b: 2 },
      { op: 'add', a: -1, b: 5 },
      { op: 'add', a: 101, b: 2 },
      { op: 'add', a: Number.NaN, b: 2 },
    ]);
    expect(queuedRes).toEqual({ queued: 3, totalQueue: 3 });
    expect(api.blocks.getQueuedFacts()).toEqual([
      { op: 'add', a: 4, b: 6, weight: 2 },
      { op: 'sub', a: 10, b: 3 },
      { op: 'mul', a: 3, b: 4 },
    ]);

    const allBlueprints = api.folio.queryBlueprints();
    expect(allBlueprints).toHaveLength(FIGURA_BLUEPRINTS.length);
    const flapkit = allBlueprints.find((bp) => bp.id === 'flapkit');
    expect(flapkit?.captured).toBe(true);
    expect(flapkit?.foil).toBe(true);

    const capturedOnly = api.folio.queryBlueprints({ capturedOnly: true });
    expect(capturedOnly.map((bp) => bp.id)).toEqual(['flapkit', 'pipcub']);

    const dominoSubitize = api.folio.queryBlueprints({
      family: 'DOMINO',
      mathSkill: 'subitize',
    });
    expect(dominoSubitize.map((bp) => bp.id)).toEqual(['pipcub']);

    const draft = api.run.startCustomDraft({
      zone: 'zone-1',
      targetSkill: 'bonds_to_10',
      cozyMode: true,
      classId: 'base10_engineer',
    });
    expect(startCustomDraft).toHaveBeenCalledTimes(1);
    expect(draft.classId).toBe('base10_engineer');
    expect(draft.cozyMode).toBe(true);
  });

  it('dispatches JSON-RPC 2.0 requests and returns standard -32600 / -32601 / -32602 errors', () => {
    const { api } = createHarness();

    const queueResp = api.rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'blocks.queueTargetFacts',
      params: {
        facts: [
          { op: 'add', a: 7, b: 3 },
          { op: 'add', a: 500, b: 1 },
        ],
      },
    });
    expect(queueResp).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { queued: 1, totalQueue: 1 },
    });

    const getQueueResp = api.rpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'blocks.getQueuedFacts',
    });
    expect(getQueueResp.result).toEqual([{ op: 'add', a: 7, b: 3 }]);

    const folioResp = api.rpc({
      jsonrpc: '2.0',
      id: 'folio-req',
      method: 'folio.queryBlueprints',
      params: { family: 'ORIGAMI', capturedOnly: true },
    });
    expect((folioResp.result as Array<{ id: string }>).map((b) => b.id)).toEqual(['flapkit']);

    const draftResp = api.rpc({
      jsonrpc: '2.0',
      id: 4,
      method: 'run.startCustomDraft',
      params: { zone: 'zone-1', targetSkill: 'subitize', cozyMode: true, classId: 'tangram_geometer' },
    });
    expect((draftResp.result as DraftRunState).classId).toBe('tangram_geometer');

    const badRequest = api.rpc({
      jsonrpc: '1.0',
      id: 5,
      method: 'state.getSnapshot',
    } as unknown as JsonRpcRequest);
    expect(badRequest.error?.code).toBe(-32600);

    const notFound = api.rpc({
      jsonrpc: '2.0',
      id: 6,
      method: 'unknown.method',
    });
    expect(notFound.error?.code).toBe(-32601);

    const invalidFactsParam = api.rpc({
      jsonrpc: '2.0',
      id: 7,
      method: 'blocks.queueTargetFacts',
      params: { facts: 'not-an-array' },
    });
    expect(invalidFactsParam.error?.code).toBe(-32602);

    const invalidFamilyParam = api.rpc({
      jsonrpc: '2.0',
      id: 8,
      method: 'folio.queryBlueprints',
      params: { family: 'NOT_A_FAMILY' },
    });
    expect(invalidFamilyParam.error?.code).toBe(-32602);

    const invalidClassParam = api.rpc({
      jsonrpc: '2.0',
      id: 9,
      method: 'run.startCustomDraft',
      params: { classId: 'invalid_class' },
    });
    expect(invalidClassParam.error?.code).toBe(-32602);
  });

  it('installs window.TenfoldAPI when window is available', () => {
    const mockWindow: Record<string, unknown> = {};
    vi.stubGlobal('window', mockWindow);
    try {
      const api = installTenfoldAPI({
        getSnapshot: () => ({
          mode: 'title',
          visualTheme: 'default',
          zoneId: 'zone-1',
          stamps: 0,
          cozyMode: false,
          gradeLevel: 1,
          folioCapturedCount: 0,
          folioTotalRoster: 150,
          unitMiteCount: 0,
          squad: [],
          queuedFactsCount: 0,
          battle: null,
          draft: null,
        }),
        getTacticalGap: () => ({
          active: false,
          playerCol: 1,
          targetCol: 1,
          gap: 0,
          targetName: '',
          targetStability: 0,
          targetArmor: 0,
          captureMode: 'exact_zero',
        }),
        getFolio: () => ({}),
        startCustomDraft: () => ({
          active: true,
          classId: 'origami_folder',
          zoneId: 'zone-1',
          targetSkill: 'mixed',
          cozyMode: false,
          gradeLevel: 1,
          currentNodeIndex: 0,
          nodes: [],
          relics: [],
          draftSquadIds: [],
          completed: false,
        }),
      });
      expect(mockWindow.TenfoldAPI).toBe(api);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('ThemeHarmonizer', () => {
  it('parses all 4 XploreOS visualTheme values case-insensitively and defaults cleanly', () => {
    expect(parseVisualTheme('?visualTheme=obsidian')).toBe('obsidian');
    expect(parseVisualTheme('?visualTheme=TOYBOX')).toBe('toybox');
    expect(parseVisualTheme('?foo=1&visualTheme=FieldCraft&bar=2')).toBe('fieldcraft');
    expect(parseVisualTheme('visualTheme=Maker')).toBe('maker');
    expect(parseVisualTheme('?visualTheme=unknown')).toBe('default');
    expect(parseVisualTheme('')).toBe('default');
  });

  it('maps each visualTheme to the exact outer desk-mat color', () => {
    const expected: Record<VisualTheme, string> = {
      obsidian: '#0E1117',
      toybox: '#EEF6FF',
      fieldcraft: '#E8E2D5',
      maker: '#D8DCE3',
      default: '#143A2F',
    };

    for (const [theme, hex] of Object.entries(expected)) {
      expect(getDeskMatColor(theme as VisualTheme)).toBe(hex);
    }
  });

  it('applies data-theme attribute to rootEl and documentElement safely', () => {
    const rootAttrs = new Map<string, string>();
    const docAttrs = new Map<string, string>();
    const fakeRoot = {
      setAttribute: (key: string, val: string) => rootAttrs.set(key, val),
    } as unknown as HTMLElement;

    vi.stubGlobal('document', {
      documentElement: {
        setAttribute: (key: string, val: string) => docAttrs.set(key, val),
      },
    });

    try {
      const applied = applyVisualTheme('fieldcraft', fakeRoot);
      expect(applied).toBe('fieldcraft');
      expect(rootAttrs.get('data-theme')).toBe('fieldcraft');
      expect(docAttrs.get('data-theme')).toBe('fieldcraft');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Grade 1 to Grade 3 Difficulty API & Persistence', () => {
  it('supports settings.setGradeLevel direct & JSON-RPC 2.0 calls and persists gradeLevel', async () => {
    const store = new IndexedDbStore('tenfold_grade_persist_test', TENFOLD_SAVE_STORE_NAME, TENFOLD_SAVE_KEY);
    const save = createDefaultSave();
    save.gradeLevel = 2.5;
    await store.saveGame(save);

    const reloaded = await store.loadSave(createDefaultSave);
    expect(reloaded.gradeLevel).toBe(2.5);

    const exported = store.exportSaveJson(reloaded);
    const imported = store.importSaveJson(exported, createDefaultSave);
    expect(imported.gradeLevel).toBe(2.5);

    let activeGrade = reloaded.gradeLevel;
    const api = createTenfoldAPI({
      getSnapshot: () => ({
        mode: 'overworld',
        visualTheme: 'default',
        zoneId: 'zone-1',
        stamps: 10,
        cozyMode: false,
        gradeLevel: activeGrade,
        folioCapturedCount: 1,
        folioTotalRoster: 150,
        unitMiteCount: 0,
        squad: reloaded.squad,
        queuedFactsCount: 0,
        battle: null,
        draft: null,
      }),
      getTacticalGap: () => ({
        active: false,
        playerCol: 1,
        targetCol: 1,
        gap: 0,
        targetName: '',
        targetStability: 0,
        targetArmor: 0,
        captureMode: 'exact_zero',
      }),
      getFolio: () => reloaded.folio,
      startCustomDraft: (opts) => ({
        active: true,
        classId: opts.classId ?? 'origami_folder',
        zoneId: opts.zone ?? 'zone-1',
        targetSkill: opts.targetSkill ?? 'mixed',
        cozyMode: Boolean(opts.cozyMode),
        gradeLevel: opts.gradeLevel ?? activeGrade,
        currentNodeIndex: 0,
        nodes: [],
        relics: [],
        draftSquadIds: ['flapkit'],
        completed: false,
      }),
      getGradeLevel: () => activeGrade,
      setGradeLevel: (g) => {
        activeGrade = g;
      },
    });

    const direct = api.settings.setGradeLevel(3);
    expect(direct.gradeLevel).toBe(3);
    expect(direct.arrayUnlocked).toBe(true);
    expect(api.settings.getGradeLevel()).toBe(3);

    const rpcRes = api.rpc({
      jsonrpc: '2.0',
      id: 'g-1',
      method: 'settings.setGradeLevel',
      params: { gradeLevel: 1.5 },
    });
    expect(rpcRes.error).toBeUndefined();
    expect(rpcRes.result).toEqual({
      gradeLevel: 1.5,
      label: 'Grade 1+',
      arrayUnlocked: false,
    });
    expect(api.state.getSnapshot().gradeLevel).toBe(1.5);
  });
});
