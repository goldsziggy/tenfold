import type {
  BattleState,
  DraftClassId,
  DraftNodeKind,
  DraftRunNode,
  DraftRunState,
  FiguraBlueprint,
  FolioEntry,
  GachaponItem,
  GradeLevel,
  MathSkillTag,
  OverworldState,
  SquadFigura,
  TenfoldSaveData,
} from '../../contracts/tenfold.types.ts';
import {
  DRAFT_CLASSES,
  FIGURA_BLUEPRINTS,
  FIGURA_BY_ID,
  GACHAPON_CATALOG,
  SIX_ZONE_MANIFEST,
  ZONE1_WILD_SPAWNS,
} from '../../data/zone1.manifest.ts';

import { normalizeGradeLevel } from './GradeDifficulty.ts';

let squadInstanceCounter = 1;

export function createSquadMemberFromBlueprint(
  blueprint: FiguraBlueprint,
  isFoil = false,
  instanceId?: string
): SquadFigura {
  return {
    instanceId: instanceId ?? `sq-${blueprint.id}-${squadInstanceCounter++}`,
    blueprintId: blueprint.id,
    name: blueprint.name,
    family: blueprint.family,
    hp: blueprint.baseHp,
    maxHp: blueprint.baseHp,
    armor: blueprint.baseArmor,
    isFoil,
    stickers: [],
  };
}

export function createInitialSave(now = Date.now()): TenfoldSaveData {
  const tapelashBp = FIGURA_BY_ID.tapelash;
  const flapkitBp = FIGURA_BY_ID.flapkit;

  const starterLead = createSquadMemberFromBlueprint(tapelashBp, false, 'sq-starter-tapelash');
  const starterSecond = createSquadMemberFromBlueprint(flapkitBp, false, 'sq-starter-flapkit');

  const folio: Record<string, FolioEntry> = {
    tapelash: {
      blueprintId: 'tapelash',
      captured: true,
      foil: false,
      captureCount: 1,
      bestPrecision: 100,
      unlockedAt: now,
    },
    flapkit: {
      blueprintId: 'flapkit',
      captured: true,
      foil: false,
      captureCount: 1,
      bestPrecision: 100,
      unlockedAt: now,
    },
  };

  return {
    version: 1,
    savedAt: now,
    stamps: 30,
    activeZoneId: 'zone-1',
    cozyMode: false,
    gradeLevel: 1,
    unlockedZones: ['zone-1'],
    unlockedBridges: [],
    squad: [starterLead, starterSecond],
    unitMiteCount: 8,
    folio,
    inventory: {
      tapePatches: 1,
      foilCompasses: 0,
      stickers: [],
      outfits: ['toymaker_default'],
      equippedOutfit: 'toymaker_default',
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

export function healSquadAtOrigamiPress(
  save: TenfoldSaveData,
  now = Date.now()
): TenfoldSaveData {
  return {
    ...save,
    savedAt: now,
    squad: save.squad.map((member) => ({
      ...member,
      hp: member.maxHp,
    })),
  };
}

export interface BuyGachaponResult {
  ok: boolean;
  save: TenfoldSaveData;
  item?: GachaponItem;
  reason?: string;
}

export function buyGachaponItem(
  save: TenfoldSaveData,
  itemId: string,
  now = Date.now()
): BuyGachaponResult {
  const item = GACHAPON_CATALOG.find((entry) => entry.id === itemId);
  if (!item) {
    return { ok: false, save, reason: `Unknown Gachapon item: ${itemId}` };
  }

  if (save.stamps < item.cost) {
    return {
      ok: false,
      save,
      item,
      reason: `Need ${item.cost} Folio Stamps (have ${save.stamps}).`,
    };
  }

  if (
    item.kind === 'outfit' &&
    item.outfitId &&
    save.inventory.outfits.includes(item.outfitId)
  ) {
    return {
      ok: false,
      save,
      item,
      reason: 'Outfit already owned.',
    };
  }

  const nextInventory = {
    ...save.inventory,
    stickers: [...save.inventory.stickers],
    outfits: [...save.inventory.outfits],
  };

  let nextSquad = save.squad.map((member) => ({
    ...member,
    stickers: [...member.stickers],
  }));

  switch (item.kind) {
    case 'tape_patch':
      nextInventory.tapePatches += 1;
      break;
    case 'compass':
      nextInventory.foilCompasses += 1;
      break;
    case 'sticker':
      if (item.sticker) {
        nextInventory.stickers.push(item.sticker);
        if (nextSquad.length > 0 && !nextSquad[0].stickers.includes(item.sticker)) {
          nextSquad[0].stickers.push(item.sticker);
        }
      }
      break;
    case 'outfit':
      if (item.outfitId) {
        nextInventory.outfits.push(item.outfitId);
        nextInventory.equippedOutfit = item.outfitId;
      }
      break;
  }

  const nextSave: TenfoldSaveData = {
    ...save,
    savedAt: now,
    stamps: save.stamps - item.cost,
    inventory: nextInventory,
    squad: nextSquad,
  };

  return { ok: true, save: nextSave, item };
}

export function canFuseUnitMites(save: TenfoldSaveData): boolean {
  return save.unitMiteCount >= 10;
}

export interface FuseUnitMitesResult {
  ok: boolean;
  save: TenfoldSaveData;
  reason?: string;
}

export function fuseUnitMitesToRodtower(
  save: TenfoldSaveData,
  now = Date.now()
): FuseUnitMitesResult {
  if (!canFuseUnitMites(save)) {
    return {
      ok: false,
      save,
      reason: `Need 10 Unit-Mites to weld Rodtower-10 (currently ${save.unitMiteCount}/10).`,
    };
  }

  const rodtowerBp = FIGURA_BY_ID.rodtower10;
  const existingEntry = save.folio.rodtower10;
  const nextFolio: Record<string, FolioEntry> = {
    ...save.folio,
    rodtower10: {
      blueprintId: 'rodtower10',
      captured: true,
      foil: existingEntry?.foil ?? false,
      captureCount: (existingEntry?.captureCount ?? 0) + 1,
      bestPrecision: Math.max(existingEntry?.bestPrecision ?? 0, 100),
      unlockedAt: existingEntry?.unlockedAt ?? now,
    },
  };

  const nextSquad = save.squad.map((m) => ({ ...m, stickers: [...m.stickers] }));
  const alreadyInSquad = nextSquad.some((m) => m.blueprintId === 'rodtower10');
  if (!alreadyInSquad) {
    const rodMember = createSquadMemberFromBlueprint(rodtowerBp, false);
    if (nextSquad.length < 3) {
      nextSquad.push(rodMember);
    } else {
      nextSquad[nextSquad.length - 1] = rodMember;
    }
  }

  const nextSave: TenfoldSaveData = {
    ...save,
    savedAt: now,
    unitMiteCount: save.unitMiteCount - 10,
    folio: nextFolio,
    squad: nextSquad,
    stats: {
      ...save.stats,
      base10Fusions: save.stats.base10Fusions + 1,
    },
  };

  return { ok: true, save: nextSave };
}

export function recordBattleOutcome(
  save: TenfoldSaveData,
  battle: BattleState,
  now = Date.now()
): TenfoldSaveData {
  const nextSquad = save.squad.map((member) =>
    member.instanceId === battle.player.id
      ? { ...member, hp: Math.max(0, Math.min(member.maxHp, battle.player.hp)) }
      : { ...member }
  );

  const nextFolio: Record<string, FolioEntry> = { ...save.folio };
  let nextUnitMiteCount = save.unitMiteCount;
  let nextExactZeroCaptures = save.stats.exactZeroCaptures;
  let nextExactZeroStreak = save.stats.exactZeroStreak;
  let nextBestStreak = save.stats.bestExactZeroStreak;
  const nextZonesCleared = [...save.stats.zonesCleared];
  const nextUnlockedZones = [...save.unlockedZones];

  if (battle.phase === 'captured' && battle.capturedBlueprintId) {
    const bpId = battle.capturedBlueprintId;
    const prev = nextFolio[bpId];
    nextFolio[bpId] = {
      blueprintId: bpId,
      captured: true,
      foil: Boolean(prev?.foil || battle.capturedFoil),
      captureCount: (prev?.captureCount ?? 0) + 1,
      bestPrecision: Math.max(prev?.bestPrecision ?? 0, battle.capturedFoil ? 100 : 85),
      unlockedAt: prev?.unlockedAt ?? now,
    };

    if (bpId === 'unitmite') {
      nextUnitMiteCount += 1;
    }

    nextExactZeroCaptures += 1;
    nextExactZeroStreak += 1;
    nextBestStreak = Math.max(nextBestStreak, nextExactZeroStreak);
  } else if (battle.phase === 'victory') {
    if (battle.encounterKind === 'boss' && !nextZonesCleared.includes(battle.zoneId)) {
      nextZonesCleared.push(battle.zoneId);
      const currentZoneIdx = SIX_ZONE_MANIFEST.findIndex((z) => z.id === battle.zoneId);
      const nextZone = SIX_ZONE_MANIFEST[currentZoneIdx + 1];
      if (nextZone && !nextUnlockedZones.includes(nextZone.id)) {
        nextUnlockedZones.push(nextZone.id);
      }
    }
  } else if (battle.phase === 'defeat') {
    nextExactZeroStreak = 0;
  }

  return {
    ...save,
    savedAt: now,
    stamps: save.stamps + battle.rewardStamps,
    unlockedZones: nextUnlockedZones,
    squad: nextSquad,
    unitMiteCount: nextUnitMiteCount,
    folio: nextFolio,
    stats: {
      ...save.stats,
      totalBattles: save.stats.totalBattles + 1,
      exactZeroCaptures: nextExactZeroCaptures,
      exactZeroStreak: nextExactZeroStreak,
      bestExactZeroStreak: nextBestStreak,
      zonesCleared: nextZonesCleared,
    },
  };
}

export function createInitialOverworldState(save: TenfoldSaveData): OverworldState {
  const zone =
    SIX_ZONE_MANIFEST.find((entry) => entry.id === save.activeZoneId) ??
    SIX_ZONE_MANIFEST[0];

  return {
    zoneId: zone.id,
    zoneTitle: zone.name,
    plazaTitle: zone.plazaName,
    playerX: 0.3,
    playerY: 0.62,
    playerFacing: 1,
    playerMoving: false,
    unlockedBridges: [...save.unlockedBridges],
    nearbyStationId: null,
    nearbyWildId: null,
    spawns: ZONE1_WILD_SPAWNS.map((spawn) => ({ ...spawn })),
    architectDefeated: save.stats.zonesCleared.includes(zone.id),
  };
}

export interface UnlockBridgeResult {
  save: TenfoldSaveData;
  overworld: OverworldState;
  newlyUnlocked: boolean;
}

export function unlockOverworldBridge(
  save: TenfoldSaveData,
  overworld: OverworldState,
  bridgeId: string,
  now = Date.now()
): UnlockBridgeResult {
  const inSave = save.unlockedBridges.includes(bridgeId);
  const inOverworld = overworld.unlockedBridges.includes(bridgeId);
  if (inSave && inOverworld) {
    return { save, overworld, newlyUnlocked: false };
  }

  const nextSave: TenfoldSaveData = inSave
    ? save
    : {
        ...save,
        savedAt: now,
        unlockedBridges: [...save.unlockedBridges, bridgeId],
      };

  const nextOverworld: OverworldState = inOverworld
    ? overworld
    : {
        ...overworld,
        unlockedBridges: [...overworld.unlockedBridges, bridgeId],
      };

  return {
    save: nextSave,
    overworld: nextOverworld,
    newlyUnlocked: true,
  };
}

export interface CreateDraftRunOptions {
  classId: DraftClassId;
  zoneId?: string;
  targetSkill?: MathSkillTag | 'mixed';
  cozyMode?: boolean;
  gradeLevel?: GradeLevel;
}

const DRAFT_BLUEPRINT_TEMPLATE: Array<{
  kind: DraftNodeKind;
  title: string;
  defaultBlueprintId?: string;
}> = [
  { kind: 'wild_diorama', title: 'Wild Diorama I', defaultBlueprintId: 'pipcub' },
  { kind: 'balance_trial', title: 'Balance Trial', defaultBlueprintId: 'fivebar' },
  { kind: 'gachapon_kiosk', title: 'Gachapon Kiosk' },
  { kind: 'wild_diorama', title: 'Wild Diorama II', defaultBlueprintId: 'unitmite' },
  { kind: 'fusion_anvil', title: 'Base-10 Fusion Anvil' },
  { kind: 'origami_press', title: 'Origami Press' },
  { kind: 'alpha_construct', title: 'Alpha Construct', defaultBlueprintId: 'trigonix' },
  { kind: 'boss_architect', title: 'Architect Una Trial', defaultBlueprintId: 'decastag' },
];

export function createDraftRun(options: CreateDraftRunOptions): DraftRunState {
  const classDef =
    DRAFT_CLASSES.find((entry) => entry.id === options.classId) ?? DRAFT_CLASSES[0];
  const zoneId = options.zoneId ?? 'zone-1';
  const targetSkill = options.targetSkill ?? 'mixed';

  const skillMatches =
    targetSkill !== 'mixed'
      ? FIGURA_BLUEPRINTS.filter(
          (bp) => bp.mathSkill === targetSkill && bp.id !== 'decastag'
        )
      : [];

  let matchCursor = 0;
  const nodes: DraftRunNode[] = DRAFT_BLUEPRINT_TEMPLATE.map((tmpl, index) => {
    let blueprintId = tmpl.defaultBlueprintId;
    if (
      blueprintId &&
      tmpl.kind !== 'boss_architect' &&
      skillMatches.length > 0
    ) {
      blueprintId = skillMatches[matchCursor % skillMatches.length].id;
      matchCursor += 1;
    }
    return {
      index,
      title: tmpl.title,
      kind: tmpl.kind,
      ...(blueprintId ? { blueprintId } : {}),
      completed: false,
      unlocked: index === 0,
    };
  });

  return {
    active: true,
    classId: classDef.id,
    zoneId,
    targetSkill,
    cozyMode: Boolean(options.cozyMode),
    gradeLevel: normalizeGradeLevel(options.gradeLevel ?? 1),
    currentNodeIndex: 0,
    nodes,
    relics: [classDef.relic],
    draftSquadIds: [classDef.starterBlueprintId],
    completed: false,
  };
}

export function completeDraftNode(
  run: DraftRunState,
  nodeIndex: number,
  rewardBlueprintId?: string
): DraftRunState {
  if (nodeIndex < 0 || nodeIndex >= run.nodes.length) return run;
  const targetNode = run.nodes[nodeIndex];
  if (!targetNode.unlocked) return run;

  const isFinalNode = nodeIndex === run.nodes.length - 1;
  const nextNodes = run.nodes.map((node, idx) => {
    if (idx === nodeIndex) {
      return { ...node, completed: true };
    }
    if (idx === nodeIndex + 1) {
      return { ...node, unlocked: true };
    }
    return { ...node };
  });

  const nextSquadIds =
    rewardBlueprintId && !run.draftSquadIds.includes(rewardBlueprintId)
      ? [...run.draftSquadIds, rewardBlueprintId]
      : [...run.draftSquadIds];

  return {
    ...run,
    nodes: nextNodes,
    currentNodeIndex: isFinalNode ? nodeIndex : nodeIndex + 1,
    draftSquadIds: nextSquadIds,
    completed: isFinalNode,
    active: !isFinalNode,
  };
}
