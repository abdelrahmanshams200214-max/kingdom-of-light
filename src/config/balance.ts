import rawLevelsData from '../data/levels.json';
import type {
  ElementDefinition,
  ElementType,
  EndingDefinition,
  EndingId,
  GameData,
  GameSaveData,
  GrimoireRule,
  LevelConfig,
  NarrativeState,
  PrincessVitalsState,
  WorldConfig
} from '../types/gameTypes';

export const GAME_DATA: GameData = rawLevelsData as unknown as GameData;

export const SAVE_STORAGE_KEY = 'kol_save_v2_2';
export const SAVE_SCHEMA_VERSION = '2.2.0';
export const REGISTRY_SERVICES_KEY = 'kol_services';

export const GAME_WIDTH = GAME_DATA.meta.resolution.width;
export const GAME_HEIGHT = GAME_DATA.meta.resolution.height;
export const GAME_CENTER_X = Math.floor(GAME_WIDTH / 2);

export const DEFAULT_LANGUAGE = GAME_DATA.localization.defaultLanguage;
export const ELEMENTS = GAME_DATA.elements;
export const OVERHEAT_CONFIG = GAME_DATA.overheatConfig;
export const VITAL_DEFAULTS = GAME_DATA.vitalDefaults;
export const NARRATIVE_DEFAULTS = GAME_DATA.narrativeDefaults;
export const SPELL_RULE_EFFECTS = GAME_DATA.spellRuleEffects;
export const GRIMOIRE_RULES = GAME_DATA.grimoireRules;
export const UI_LABELS = GAME_DATA.uiLabels;
export const LIVE_LINES = GAME_DATA.princessLiveLines;
export const WORLDS = GAME_DATA.worlds;
export const STORY_DIALOGUES = GAME_DATA.storyDialogues;
export const ENDINGS = GAME_DATA.endings;
export const RETENTION_CONFIG = GAME_DATA.meta.retentionConfig;

export const ELEMENT_BY_ID: Record<ElementType, ElementDefinition> = ELEMENTS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ElementType, ElementDefinition>
);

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
    chapterChoicesMade: {},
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
