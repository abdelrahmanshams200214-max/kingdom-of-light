export type Language = 'ar' | 'en';
export type TextDirection = 'rtl' | 'ltr';

export interface LocalizedText {
  ar: string;
  en: string;
}

export type AppState =
  | 'BOOT'
  | 'TITLE'
  | 'WORLD_MAP'
  | 'PLAYING_MATCH3'
  | 'PLAYING_MINIGAME'
  | 'STORY_DIALOGUE'
  | 'STORY_CHOICE'
  | 'ENDING';

export type BoardPhase =
  | 'IDLE'
  | 'SWAPPING'
  | 'RESOLVING'
  | 'SYNTHESIS_CAST'
  | 'GRAVITY'
  | 'REFILL'
  | 'DEADLOCK_CHECK'
  | 'SHUFFLING'
  | 'WIN_LOSS_CHECK';

export type Match3OverlayMode =
  | 'none'
  | 'paused'
  | 'spell_log'
  | 'settings'
  | 'story'
  | 'story_choice'
  | 'chapter_complete'
  | 'level_complete'
  | 'stage_collapse'
  | 'game_over_silent';

export type PortraitCrackLevel = 0 | 1 | 2 | 3;

export type EternalMode = 'none' | 'silent_empty' | 'rosy_dream';

export interface EndingSceneInitData {
  endingId?: EndingId;
  isPreview?: boolean;
}

export type ElementType =
  | 'SUN_CIRCLE'
  | 'LEAF_DIAMOND'
  | 'FROST_HEX'
  | 'FLAME_TRIANGLE'
  | 'SHADOW_CRESCENT'
  | 'BLOOD_SIGIL';

export type SpecialType = 'none' | 'striped_h' | 'striped_v' | 'wrapped' | 'color_bomb';
export type ObstacleType = 'none' | 'ice_1' | 'ice_2' | 'lock' | 'sand';
export type MiniGameType = 'protect_draw' | 'dig_path' | 'tangled_chains' | 'mirror_trap';

export type PortraitKey =
  | 'naive_happy'
  | 'cursed_shock'
  | 'weary_cracked'
  | 'fading_ghost'
  | 'hollow_smile'
  | 'sovereign'
  | 'free_traveler'
  | 'empty';

export type AudioMode = 'innocent_major' | 'cursed_minor' | 'wind_empty';

export type EndingId =
  | 'ending_death_silent'
  | 'ending_rosy_delusion'
  | 'ending_sovereign_redress'
  | 'ending_free_departure';

export type SpellRuleCategory =
  | 'amplify'
  | 'cancel'
  | 'purify'
  | 'freeze'
  | 'drain'
  | 'crimson'
  | 'sequence_bonus';

export type SpellBoardEffect =
  | 'clear_cross'
  | 'clear_most_common'
  | 'extra_move_and_freeze'
  | 'echo_score_bonus'
  | 'cancel_spell'
  | 'purify_blood_tile'
  | 'freeze_tiles'
  | 'shadow_insight'
  | 'unlock_one'
  | 'clear_row_and_freeze'
  | 'clear_3x3'
  | 'clear_3x3_double_obstacle'
  | 'clear_5x5'
  | 'unlock_all';

export type SpellOutcome = SpellRuleCategory | 'neutral';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PrincessVitalsState {
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  fatigue: number;
  maxFatigue: number;
  elixirs: number;
  lastSessionAt: number;
  maxSeenWallClockMs?: number;
}

export interface NarrativeState {
  soul: number;
  sanity: number;
  knowledge: number;
  deaths: number;
  forbiddenMerges: number;
  mercyChoices: number;
  leaveChoices: number;
  motherEchoUsed: boolean;
}

export interface SpellLogEntry {
  ruleId: string;
  pairKey: string;
  outcome: SpellOutcome;
  count: number;
  firstDiscoveredAt: number;
  lastUsedAt: number;
}

export interface GameSettings {
  mutedSfx: boolean;
  mutedMusic: boolean;
  reducedMotion: boolean;
}

export interface GameSaveData {
  schemaVersion: string;
  language: Language;
  currentWorldId: number;
  currentLevelId: string;
  unlockedLevelIds: string[];
  rewardedLevelIds: string[];
  chapterChoicesMade: Record<string, string>;
  consecutiveFailsByLevel: Record<string, number>;
  vitals: PrincessVitalsState;
  narrative: NarrativeState;
  spellLog: Record<string, SpellLogEntry>;
  insightBonusClaimed: boolean;
  settings: GameSettings;
  curseTriggered: boolean;
  bloodDebugEnabled: boolean;
}

export interface ElementDefinition {
  id: ElementType;
  name: LocalizedText;
  shape: 'circle' | 'diamond' | 'hexagon' | 'triangle' | 'crescent' | 'sigil';
  colorHex: string;
  polarity: number;
  nature: LocalizedText;
  unlockLevelId: string;
}

export interface OverheatConfig {
  element: ElementType;
  consecutiveMovesThreshold: number;
  hpDelta: number;
  soulDelta: number;
  fatigueSpike: number;
}

export interface SpellRuleEffect {
  category: SpellRuleCategory;
  boardEffect: SpellBoardEffect;
  scoreDelta: number;
  scoreMultiplierBonus: number;
  extraMoves: number;
  manaDelta: number;
  hpDelta: number;
  freezeShapesCount: number;
  fatigueSpike: number;
  soulDelta: number;
  sanityDelta: number;
  knowledgeDelta: number;
  forbiddenMergesDelta: number;
  stacksWithBasePair: boolean;
}

export interface GrimoireRule {
  ruleId: string;
  chapter: LocalizedText;
  title: LocalizedText;
  formula: string[];
  princessNote: LocalizedText;
}

export interface WorldPalette {
  bg: string;
  panel: string;
  primary: string;
  accent: string;
  corrupted: string;
}

export interface WorldAudioConfig {
  mode: AudioMode;
  tempoMultiplier: number;
  droneVolume: number;
}

export interface LevelGoal {
  kind: 'score' | 'collect_element' | 'break_question_box' | 'clear_obstacle' | string;
  target: number;
  element?: ElementType;
  obstacle?: ObstacleType;
}

export type LevelObstacleEntry =
  | { row: number; col: number; type: ObstacleType }
  | { type: ObstacleType; cells: Array<[number, number]> };

export interface StoryChoiceOption {
  id: string;
  label: LocalizedText;
  effect: Partial<Pick<NarrativeState, 'soul' | 'sanity' | 'knowledge' | 'mercyChoices' | 'leaveChoices'>>;
}

export interface LevelConfig {
  id: string;
  type: 'match3' | 'minigame' | 'story_choice';
  pacingRole?: string;
  rows?: number;
  cols?: number;
  allowedElements?: ElementType[];
  bloodSpawnWeight?: number;
  movesLimit?: number;
  hasQuestionBox?: boolean;
  questionBoxPos?: { row: number; col: number };
  questionBoxHitsRequired?: number;
  goals?: LevelGoal[];
  obstacles?: LevelObstacleEntry[];
  miniGameType?: MiniGameType;
  storyIntroLine?: LocalizedText;
  storyWinLine?: LocalizedText;
  params?: Record<string, unknown>;
  storyTriggerBefore?: string | null;
  storyTriggerAfter?: string | null;
  knowledgeReward?: number;
  choices?: StoryChoiceOption[];
}

export interface WorldConfig {
  worldId: number;
  name: LocalizedText;
  themeKey: string;
  newObstacle: string | null;
  miniGameType: MiniGameType;
  audio: WorldAudioConfig;
  palette: WorldPalette;
  levels: LevelConfig[];
}

export interface StoryDialogue {
  speaker: LocalizedText;
  portrait: PortraitKey;
  whisper?: boolean;
  isWhisper?: boolean;
  lines: LocalizedText[];
}

export interface EndingDefinition {
  id: EndingId;
  priority: number;
  title: LocalizedText;
  condition: Record<string, unknown>;
  portrait: PortraitKey;
  allowContinueEmptyBoard: boolean;
  audioOverride?: AudioMode;
  paletteOverride?: WorldPalette;
  lines: LocalizedText[];
}

export interface UiLabels {
  start: LocalizedText;
  continue: LocalizedText;
  skip: LocalizedText;
  retry: LocalizedText;
  next: LocalizedText;
  close: LocalizedText;
  langToggle: LocalizedText;
  movesInnocent: LocalizedText;
  movesCursed: LocalizedText;
  scoreInnocent: LocalizedText;
  scoreCursed: LocalizedText;
  hpLabel: LocalizedText;
  manaLabel: LocalizedText;
  fatigueLabel: LocalizedText;
  lowManaWarning: LocalizedText;
  elixirBtn: LocalizedText;
  spellLogBtn: LocalizedText;
  spellLogEmpty: LocalizedText;
  spellLogNewEntry: LocalizedText;
  collapseTitle: LocalizedText;
  collapseBody: LocalizedText;
}

export interface VitalDefaults {
  hp: number;
  maxHp: number;
  hpOnRetryAfterCollapse: number;
  mana: number;
  maxMana: number;
  fatigue: number;
  maxFatigue: number;
  fatiguePerMove: number;
  fatigueSpikeForbiddenSpell: number;
  fatigueSpikeLowManaMove: number;
  fatigueSpikeOnLoss: number;
  lowManaThreshold: number;
  lowManaSpellPowerMultiplier: number;
  manaRegenPerHourOffline: number;
  hpRegenPerHourOffline: number;
  fatigueDecayPerHourOffline: number;
  nextDayExhaustionFatigueThreshold: number;
  elixirsStart: number;
  elixirRestoreHp: number;
  elixirRestoreMana: number;
  elixirFatigueRelief: number;
}

export interface NarrativeDefaults {
  soul: number;
  sanity: number;
  knowledge: number;
  deaths: number;
  forbiddenMerges: number;
  mercyChoices: number;
  leaveChoices: number;
  motherEchoUsed: boolean;
  motherEchoRestoreSoul: number;
  motherEchoRestoreHp: number;
  grimoireInsightThreshold: number;
  grimoireInsightReward: {
    knowledge: number;
    sanity: number;
  };
  deathPenalty: {
    soul: number;
    sanity: number;
  };
}

export interface PrincessLiveLines {
  lowMana: LocalizedText[];
  lowHp: LocalizedText[];
  highFatigue: LocalizedText[];
  nextDayStillTired: LocalizedText[];
  elixirUsed: LocalizedText[];
  cruelSpell: LocalizedText[];
  canceledSpell: LocalizedText[];
  frozenShapes: LocalizedText[];
}

export interface GameData {
  schemaVersion: string;
  gameTitle: LocalizedText;
  localization: {
    defaultLanguage: Language;
    supportedLanguages: Language[];
    arabicRegister: string;
  };
  meta: {
    engine: string;
    resolution: { width: number; height: number };
    defaultBoard: { rows: number; cols: number };
    style: string;
    buildStrategy: string;
    countingRuleBaseShapes: number;
    retentionConfig: {
      hintIdleMs: number;
      betrayingHintSanityThreshold: number;
      softMercyThresholds: Array<{ minFails: number; mercyFactor: number }>;
      pitchEscalationCents: number;
      maxPitchDetuneCents: number;
    };
  };
  elements: ElementDefinition[];
  overheatConfig: OverheatConfig;
  uiLabels: UiLabels;
  vitalDefaults: VitalDefaults;
  narrativeDefaults: NarrativeDefaults;
  spellLogConfig: {
    recordAllAttempts: boolean;
    showZeroTutorials: boolean;
    showAttemptCounter: boolean;
  };
  spellRuleEffects: Record<string, SpellRuleEffect>;
  grimoireRules: GrimoireRule[];
  princessLiveLines: PrincessLiveLines;
  worlds: WorldConfig[];
  storyDialogues: Record<string, StoryDialogue>;
  endings: EndingDefinition[];
}
