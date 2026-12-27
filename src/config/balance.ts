import rawLevelsData from '../data/levels.json';
import { createDefaultWorldState } from '../core/world/WorldStateSystem';
import { V2_INTERACTIONS } from '../magic/ElementMatrix';
import {
  CRIMSON_OVERLOAD_CONFIG,
  V2_CORE_DATA,
  V2_ELEMENT_BY_ID,
  V2_ELEMENTS,
  WORLD_ELEMENT_SCHEDULE
} from '../magic/ElementSystem';
import type {
  ElementDefinition,
  ElementType,
  EndingDefinition,
  EndingId,
  GameData,
  GameSaveData,
  GrimoireRule,
  LevelConfig,
  NarrativeDefaults,
  NarrativeState,
  OverheatConfig,
  PrincessVitalsState,
  WorldConfig
} from '../types/gameTypes';

export const GAME_DATA: GameData = rawLevelsData as unknown as GameData;
export const V2_CORE = V2_CORE_DATA;

export const LEGACY_SAVE_STORAGE_KEY = V2_CORE_DATA.meta.legacySaveKey; // 'kol_save_v2_2'
export const LEGACY_SAVE_SCHEMA_VERSION = '2.2.0';
export const SAVE_STORAGE_KEY = V2_CORE_DATA.meta.v2SaveKey; // 'kol_save_v3_0'
export const SAVE_SCHEMA_VERSION = V2_CORE_DATA.schemaVersion; // '3.0.0'
export const REGISTRY_SERVICES_KEY = 'kol_services';

export const GAME_WIDTH = GAME_DATA.meta.resolution.width;
export const GAME_HEIGHT = GAME_DATA.meta.resolution.height;
export const GAME_CENTER_X = Math.floor(GAME_WIDTH / 2);

export const DEFAULT_LANGUAGE = GAME_DATA.localization.defaultLanguage;
export const ELEMENTS: readonly ElementDefinition[] = V2_ELEMENTS;
export const ELEMENT_BY_ID: Record<ElementType, ElementDefinition> = V2_ELEMENT_BY_ID;

export const OVERHEAT_CONFIG: OverheatConfig = {
  element: V2_CORE_DATA.meta.overheatElement,
  consecutiveMovesThreshold: V2_CORE_DATA.meta.overheatThreshold,
  hpDelta: V2_CORE_DATA.meta.overheatPenalty.hp,
  soulDelta: V2_CORE_DATA.meta.overheatPenalty.soul,
  fatigueSpike: V2_CORE_DATA.meta.overheatPenalty.fatigue
};

export const VITAL_DEFAULTS = {
  ...GAME_DATA.vitalDefaults,
  fatiguePerMove: V2_CORE_DATA.meta.fatiguePerMove ?? GAME_DATA.vitalDefaults.fatiguePerMove,
  lowManaThreshold: V2_CORE_DATA.meta.lowManaThreshold,
  lowManaSpellPowerMultiplier: V2_CORE_DATA.meta.lowManaPowerMultiplier
};

export const NARRATIVE_DEFAULTS: NarrativeDefaults = {
  ...GAME_DATA.narrativeDefaults,
  grimoireInsightThreshold: V2_CORE_DATA.meta.insightThreshold,
  grimoireInsightReward: {
    knowledge: V2_CORE_DATA.meta.insightReward.knowledge,
    sanity: V2_CORE_DATA.meta.insightReward.sanity
  }
};

export const LEGACY_SPELL_RULE_EFFECTS = GAME_DATA.spellRuleEffects;
export const LEGACY_GRIMOIRE_RULES = GAME_DATA.grimoireRules;

export const GRIMOIRE_RULES: GrimoireRule[] = V2_INTERACTIONS.map((item) => {
  const isSelf = item.elements[0] === item.elements[1];
  return {
    ruleId: item.id,
    chapter: isSelf
      ? { ar: 'باب الرنين الذاتي', en: 'Chapter of Self-Resonance' }
      : item.soulAffecting
        ? { ar: 'باب الحدود والختم القرمزي', en: 'Chapter of Thresholds & Crimson Seal' }
        : { ar: 'باب التفاعلات العنصرية المحايدة', en: 'Chapter of Neutral Elemental Synthesis' },
    title: item.title,
    crimsonTitle: item.crimsonTitle,
    formula: [item.elements[0], item.elements[1]],
    princessNote: item.princessNote.safe,
    crimsonNote: item.princessNote.crimson,
    soulAffecting: item.soulAffecting
  };
});

export const SPELL_RULE_EFFECTS = GAME_DATA.spellRuleEffects;
export const UI_LABELS = GAME_DATA.uiLabels;
export const LIVE_LINES = GAME_DATA.princessLiveLines;
export const WORLDS = GAME_DATA.worlds;
export const STORY_DIALOGUES = GAME_DATA.storyDialogues;
export const ENDINGS = GAME_DATA.endings;
export const RETENTION_CONFIG = GAME_DATA.meta.retentionConfig;

export const GRIMOIRE_BY_ID: Record<string, GrimoireRule> = GRIMOIRE_RULES.reduce(
  (acc, rule) => {
    acc[rule.ruleId] = rule;
    return acc;
  },
  {} as Record<string, GrimoireRule>
);

export const ENDING_BY_ID: Record<EndingId, EndingDefinition> = ENDINGS.reduce(
  (acc, ending) => {
    acc[ending.id] = ending;
    return acc;
  },
  {} as Record<EndingId, EndingDefinition>
);

export interface V2BalanceParityReport {
  ok: boolean;
  errors: string[];
}

/**
 * Schema Parity Guard: guarantees balance.ts never drifts from src/data/v2_core.json
 * (especially insightThreshold=13 and overheatPenalty.soul=0 vs v1.0 legacy -4).
 */
export function checkV2BalanceParity(): V2BalanceParityReport {
  const errors: string[] = [];

  if (NARRATIVE_DEFAULTS.grimoireInsightThreshold !== V2_CORE_DATA.meta.insightThreshold) {
    errors.push(
      `insightThreshold mismatch: balance=${NARRATIVE_DEFAULTS.grimoireInsightThreshold} vs v2_core=${V2_CORE_DATA.meta.insightThreshold}`
    );
  }
  if (NARRATIVE_DEFAULTS.grimoireInsightThreshold !== 13) {
    errors.push(`Expected insightThreshold=13, got ${NARRATIVE_DEFAULTS.grimoireInsightThreshold}`);
  }
  if (OVERHEAT_CONFIG.element !== V2_CORE_DATA.meta.overheatElement) {
    errors.push(
      `overheatElement mismatch: balance=${OVERHEAT_CONFIG.element} vs v2_core=${V2_CORE_DATA.meta.overheatElement}`
    );
  }
  if (OVERHEAT_CONFIG.soulDelta !== V2_CORE_DATA.meta.overheatPenalty.soul) {
    errors.push(
      `overheatPenalty.soul mismatch: balance=${OVERHEAT_CONFIG.soulDelta} vs v2_core=${V2_CORE_DATA.meta.overheatPenalty.soul}`
    );
  }
  if (OVERHEAT_CONFIG.soulDelta !== 0) {
    errors.push(`Expected v2 overheatPenalty.soul=0 (not legacy -4), got ${OVERHEAT_CONFIG.soulDelta}`);
  }
  if (GAME_DATA.overheatConfig.soulDelta !== V2_CORE_DATA.meta.overheatPenalty.soul) {
    errors.push(
      `levels.json overheatConfig.soulDelta mismatch: levels=${GAME_DATA.overheatConfig.soulDelta} vs v2_core=${V2_CORE_DATA.meta.overheatPenalty.soul}`
    );
  }
  if (OVERHEAT_CONFIG.hpDelta !== V2_CORE_DATA.meta.overheatPenalty.hp) {
    errors.push(
      `overheatPenalty.hp mismatch: balance=${OVERHEAT_CONFIG.hpDelta} vs v2_core=${V2_CORE_DATA.meta.overheatPenalty.hp}`
    );
  }
  if (OVERHEAT_CONFIG.fatigueSpike !== V2_CORE_DATA.meta.overheatPenalty.fatigue) {
    errors.push(
      `overheatPenalty.fatigue mismatch: balance=${OVERHEAT_CONFIG.fatigueSpike} vs v2_core=${V2_CORE_DATA.meta.overheatPenalty.fatigue}`
    );
  }
  if (VITAL_DEFAULTS.lowManaThreshold !== V2_CORE_DATA.meta.lowManaThreshold) {
    errors.push(
      `lowManaThreshold mismatch: balance=${VITAL_DEFAULTS.lowManaThreshold} vs v2_core=${V2_CORE_DATA.meta.lowManaThreshold}`
    );
  }
  if (VITAL_DEFAULTS.lowManaSpellPowerMultiplier !== V2_CORE_DATA.meta.lowManaPowerMultiplier) {
    errors.push(
      `lowManaPowerMultiplier mismatch: balance=${VITAL_DEFAULTS.lowManaSpellPowerMultiplier} vs v2_core=${V2_CORE_DATA.meta.lowManaPowerMultiplier}`
    );
  }
  if (
    V2_CORE_DATA.meta.fatiguePerMove !== undefined &&
    (GAME_DATA.vitalDefaults.fatiguePerMove !== V2_CORE_DATA.meta.fatiguePerMove ||
      VITAL_DEFAULTS.fatiguePerMove !== V2_CORE_DATA.meta.fatiguePerMove)
  ) {
    errors.push(
      `fatiguePerMove mismatch: levels=${GAME_DATA.vitalDefaults.fatiguePerMove} vs v2_core=${V2_CORE_DATA.meta.fatiguePerMove}`
    );
  }
  for (const sched of WORLD_ELEMENT_SCHEDULE) {
    const level = WORLDS.flatMap((w) => w.levels).find((l) => l.id === sched.levelId);
    if (!level || level.movesLimit !== sched.movesLimit) {
      errors.push(
        `movesLimit parity mismatch on ${sched.levelId}: levels=${level?.movesLimit} vs v2_core=${sched.movesLimit}`
      );
    }
  }
  if (SAVE_STORAGE_KEY !== V2_CORE_DATA.meta.v2SaveKey) {
    errors.push(`SAVE_STORAGE_KEY mismatch: ${SAVE_STORAGE_KEY} vs ${V2_CORE_DATA.meta.v2SaveKey}`);
  }
  if (LEGACY_SAVE_STORAGE_KEY !== V2_CORE_DATA.meta.legacySaveKey) {
    errors.push(
      `LEGACY_SAVE_STORAGE_KEY mismatch: ${LEGACY_SAVE_STORAGE_KEY} vs ${V2_CORE_DATA.meta.legacySaveKey}`
    );
  }
  if (ELEMENTS.length !== 6 || !ELEMENTS.every((e) => e.morallyNeutral)) {
    errors.push('ELEMENTS must contain exactly 6 morally neutral v2 elements');
  }
  if (GRIMOIRE_RULES.length !== 21 || V2_INTERACTIONS.length !== 21) {
    errors.push(`Expected 21 v2 interaction families, got ${GRIMOIRE_RULES.length}`);
  }
  const soulAffectingCount = V2_INTERACTIONS.filter((i) => i.soulAffecting).length;
  if (soulAffectingCount !== CRIMSON_OVERLOAD_CONFIG.soulAffectingCount) {
    errors.push(
      `soulAffecting count mismatch: actual=${soulAffectingCount} vs config=${CRIMSON_OVERLOAD_CONFIG.soulAffectingCount}`
    );
  }

  return { ok: errors.length === 0, errors };
}

export function getWorldConfig(worldId: number): WorldConfig {
  return WORLDS.find((w) => w.worldId === worldId) ?? WORLDS[0];
}

export interface CampaignNodeRef {
  world: WorldConfig;
  level: LevelConfig;
  worldIndex: number;
  levelIndexInWorld: number;
  globalIndex: number;
}

export function getAllCampaignNodes(): CampaignNodeRef[] {
  const nodes: CampaignNodeRef[] = [];
  let globalIndex = 0;
  WORLDS.forEach((world, worldIndex) => {
    world.levels.forEach((level, levelIndexInWorld) => {
      nodes.push({ world, level, worldIndex, levelIndexInWorld, globalIndex });
      globalIndex += 1;
    });
  });
  return nodes;
}

export function findCampaignNode(levelId: string): CampaignNodeRef | null {
  const all = getAllCampaignNodes();
  return all.find((n) => n.level.id === levelId) ?? null;
}

export function getNextCampaignNode(levelId: string): CampaignNodeRef | null {
  const all = getAllCampaignNodes();
  const idx = all.findIndex((n) => n.level.id === levelId);
  if (idx < 0 || idx >= all.length - 1) return null;
  return all[idx + 1];
}

export function getMiniGameSceneKey(
  levelId: string
): 'ProtectDrawScene' | 'DigPathScene' | 'TangledChainsScene' | 'MirrorTrapScene' {
  switch (levelId) {
    case 'w2_mg1':
      return 'DigPathScene';
    case 'w3_mg1':
      return 'TangledChainsScene';
    case 'w4_mg1':
      return 'MirrorTrapScene';
    case 'w1_mg1':
    default:
      return 'ProtectDrawScene';
  }
}

export function createDefaultVitals(nowMs = Date.now()): PrincessVitalsState {
  return {
    hp: VITAL_DEFAULTS.hp,
    maxHp: VITAL_DEFAULTS.maxHp,
    mana: VITAL_DEFAULTS.mana,
    maxMana: VITAL_DEFAULTS.maxMana,
    fatigue: VITAL_DEFAULTS.fatigue,
    maxFatigue: VITAL_DEFAULTS.maxFatigue,
    elixirs: VITAL_DEFAULTS.elixirsStart,
    lastSessionAt: nowMs,
    maxSeenWallClockMs: nowMs
  };
}

export function createDefaultNarrative(): NarrativeState {
  return {
    soul: NARRATIVE_DEFAULTS.soul,
    sanity: NARRATIVE_DEFAULTS.sanity,
    knowledge: NARRATIVE_DEFAULTS.knowledge,
    deaths: NARRATIVE_DEFAULTS.deaths,
    forbiddenMerges: NARRATIVE_DEFAULTS.forbiddenMerges,
    mercyChoices: NARRATIVE_DEFAULTS.mercyChoices,
    leaveChoices: NARRATIVE_DEFAULTS.leaveChoices,
    motherEchoUsed: NARRATIVE_DEFAULTS.motherEchoUsed
  };
}

export function createDefaultSaveData(nowMs = Date.now()): GameSaveData {
  const firstWorld = WORLDS[0];
  const firstLevelId = firstWorld.levels[0]?.id ?? 'w1_l1';

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    language: DEFAULT_LANGUAGE,
    currentWorldId: firstWorld.worldId,
    currentLevelId: firstLevelId,
    unlockedLevelIds: [firstLevelId],
    rewardedLevelIds: [],
    rewardedSpellKnowledgeKeys: [],
    chapterChoicesMade: {},
    decisionLedger: [],
    worldState: createDefaultWorldState(),
    consecutiveFailsByLevel: {},
    vitals: createDefaultVitals(nowMs),
    narrative: createDefaultNarrative(),
    spellLog: {},
    insightBonusClaimed: false,
    settings: {
      mutedSfx: false,
      mutedMusic: false,
      reducedMotion: false
    },
    curseTriggered: false,
    bloodDebugEnabled: false
  };
}
