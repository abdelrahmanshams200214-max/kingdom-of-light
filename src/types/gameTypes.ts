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

export type ElementV2 = 'FIRE' | 'WATER' | 'EARTH' | 'AIR' | 'LIGHT' | 'SHADOW';

export type LegacyElementType =
  | 'SUN_CIRCLE'
  | 'LEAF_DIAMOND'
  | 'FROST_HEX'
  | 'FLAME_TRIANGLE'
  | 'SHADOW_CRESCENT'
  | 'BLOOD_SIGIL';

export type ElementType = ElementV2;

export interface AltarSlotState {
  element: ElementType;
  corrupted: boolean;
}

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

export type SpellCastMode = 'safe' | 'crimson';

export type SpellRuleCategory =
  | 'amplify'
  | 'cancel'
  | 'purify'
  | 'freeze'
  | 'drain'
  | 'crimson'
  | 'crimson_overload'
  | 'sequence_bonus'
  | 'safe'
  | 'neutral';

export type SpellBoardEffect =
  // V2 Safe Effects (21)
  | 'melt_ice_or_cancel'
  | 'unlock_one'
  | 'clear_row'
  | 'reveal_and_clear_3x3_soft'
  | 'unlock_one_quietly'
  | 'restore_and_calm'
  | 'soft_shuffle_free_cap1'
  | 'purify_corrupted_tile'
  | 'freeze_two_protect_memory'
  | 'clear_sand_cells'
  | 'shield_cell_and_clear_cross'
  | 'contain_corrupted_tile_to_ice'
  | 'highlight_clue_and_clear_col'
  | 'conceal_hazard_one_turn'
  | 'silent_eclipse_reveal_trace'
  | 'clear_target_3x3'
  | 'extra_move_on_ice_and_mana'
  | 'fortify_cell_and_restore_hp'
  | 'clear_edges_light'
  | 'clear_most_common_element'
  | 'deep_isolation_calm_memory'
  // V2 Crimson Overload Effects (21)
  | 'scalding_burst_3x3'
  | 'shatter_locks_area_3x3'
  | 'clear_cross_wide'
  | 'searing_beam_5x5'
  | 'unlock_all_corrupt_trace'
  | 'forced_siphon_mana_cost_hp'
  | 'storm_shuffle_and_clear'
  | 'purge_all_corrupted_cost_hp'
  | 'abyss_freeze_row'
  | 'strip_layer_row_and_col'
  | 'rigid_bastion_hurt_hp'
  | 'burial_lock_3x3'
  | 'blinding_flash_clear_col_wide'
  | 'mute_board_drain_sanity'
  | 'false_light_5x5_truth_shock'
  | 'overburn_4x4'
  | 'tidal_surge_drain_fatigue'
  | 'petrify_zone_heavy'
  | 'cyclone_scatter'
  | 'blinding_nova'
  | 'void_rift_erase_cost_sanity'
  // Legacy v1 compatibility effects
  | 'clear_cross'
  | 'clear_most_common'
  | 'extra_move_and_freeze'
  | 'echo_score_bonus'
  | 'cancel_spell'
  | 'purify_blood_tile'
  | 'freeze_tiles'
  | 'shadow_insight'
  | 'clear_row_and_freeze'
  | 'clear_3x3'
  | 'clear_3x3_double_obstacle'
  | 'clear_5x5'
  | 'unlock_all';

export type SpellOutcome = SpellRuleCategory;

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
  modesUsed?: SpellCastMode[];
  crimsonDiscovered?: boolean;
  legacy?: boolean;
}

export interface GameSettings {
  mutedSfx: boolean;
  mutedMusic: boolean;
  reducedMotion: boolean;
}

export interface LegacyGameSaveDataV2 {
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

export interface GameSaveData {
  schemaVersion: string;
  language: Language;
  currentWorldId: number;
  currentLevelId: string;
  unlockedLevelIds: string[];
  rewardedLevelIds: string[];
  rewardedSpellKnowledgeKeys: string[];
  chapterChoicesMade: Record<string, string>;
  decisionLedger: DecisionLedgerEntry[];
  worldState: WorldState;
  consecutiveFailsByLevel: Record<string, number>;
  vitals: PrincessVitalsState;
  narrative: NarrativeState;
  spellLog: Record<string, SpellLogEntry>;
  insightBonusClaimed: boolean;
  settings: GameSettings;
  curseTriggered: boolean;
  bloodDebugEnabled: boolean;
}

export type EvidenceStatus =
  | 'rumor'
  | 'single_source'
  | 'corroborated'
  | 'verified'
  | 'contested'
  | 'discredited';

export type PositiveEvidenceStatus =
  | 'rumor'
  | 'single_source'
  | 'corroborated'
  | 'verified';

export interface EvidenceRecord {
  evidenceId: string;
  status: EvidenceStatus;
  source?: string;
  updatedAtStoryTick: number;
  note?: LocalizedText;
}

export type PolicyStatus =
  | 'proposed'
  | 'active'
  | 'under_review'
  | 'amended'
  | 'suspended'
  | 'expired'
  | 'terminated'
  | 'breached';

export type ConditionOp = 'gte' | 'lte' | 'gt' | 'lt' | 'eq';

export type ConditionStatKey =
  | 'knowledge'
  | 'sanity'
  | 'soul'
  | 'deaths'
  | 'mercyChoices'
  | 'leaveChoices';

export type ConditionCounterKey = 'mercyChoices' | 'leaveChoices';

export type ConditionNode =
  | { type: 'ALWAYS' }
  | { type: 'FACT_PRESENT'; factId: string }
  | { type: 'FACT_ABSENT'; factId: string }
  | { type: 'DECISION_CHOSEN'; decisionId: string; choiceId?: string }
  | { type: 'POLICY_STATUS'; policyId: string; status: PolicyStatus }
  | { type: 'COMPANION_PRESENT'; companionId: string }
  | { type: 'SPELL_DISCOVERED'; ruleId: string }
  | { type: 'EVIDENCE_STATUS'; evidenceId: string; status: EvidenceStatus }
  | { type: 'EVIDENCE_AT_LEAST'; evidenceId: string; status: PositiveEvidenceStatus }
  | { type: 'STAT_COMPARE'; stat: ConditionStatKey; op: ConditionOp; value: number }
  | { type: 'COMPARE_COUNTERS'; left: ConditionCounterKey; op: ConditionOp; right: ConditionCounterKey }
  | { type: 'all'; conditions: ConditionNode[] }
  | { type: 'any'; conditions: ConditionNode[] }
  | { type: 'not'; condition: ConditionNode };

export interface DecisionEffectsApplied {
  factsSet: string[];
  policyCreated?: string;
  policiesTerminated?: string[];
  consequencesScheduled: string[];
  narrativeDelta?: Partial<
    Pick<NarrativeState, 'soul' | 'sanity' | 'knowledge' | 'mercyChoices' | 'leaveChoices'>
  >;
}

export interface DecisionLedgerEntry {
  decisionId: string;
  choiceId: string;
  sequence: number;
  chapterId: string;
  storyTick: number;
  evidenceSnapshot: Array<{ evidenceId: string; status: EvidenceStatus }>;
  companionsPresent: string[];
  effectsApplied: DecisionEffectsApplied;
  legacyRecord?: boolean;
}

export interface TemporaryPolicy {
  policyId: string;
  sourceDecisionId: string;
  purpose: string;
  affectedRegions: string[];
  startStoryTick: number;
  reviewStoryTick: number;
  sunsetStoryTick: number;
  mitigations: string[];
  alternativePlanId?: string;
  oversightActor: string;
  stopConditions: ConditionNode[];
  autoRenew: false;
  status: PolicyStatus;
}

export interface PolicyTemplate {
  policyId: string;
  sourceDecisionId: string;
  purpose: string;
  affectedRegions: string[];
  reviewOffsetStoryTicks: number;
  sunsetOffsetStoryTicks: number;
  mitigations: string[];
  alternativePlanId?: string;
  oversightActor: string;
  stopConditions: ConditionNode[];
  autoRenew: false;
}

export interface PendingConsequence {
  id: string;
  dueStoryTick: number;
  priority: number;
  sourceDecisionId?: string;
  cascadeDepth: number;
}

export interface WorldNetworkState {
  heartEfficiency: number;
  solarisLoad: number;
  astralDrain: number;
}

export interface WorldRegionState {
  stability: number;
  services: number;
}

export interface WorldState {
  storyTick: number;
  facts: string[];
  network: WorldNetworkState;
  regions: Record<string, WorldRegionState>;
  institutions: Record<string, string>;
  factions: Record<string, string>;
  royalFamily: Record<string, string>;
  activePolicies: TemporaryPolicy[];
  evidence: EvidenceRecord[];
  companionsPresent: string[];
  pendingConsequences: PendingConsequence[];
  completedConsequenceIds: string[];
  rewardedSpellKnowledgeKeys: string[];
  storyTickAdvancedLevelIds: string[];
}

export interface ConsequenceEffects {
  factsSet?: string[];
  factsClear?: string[];
  regionDelta?: Record<string, Partial<WorldRegionState>>;
  networkDelta?: Partial<WorldNetworkState>;
  narrativeDelta?: Partial<
    Pick<NarrativeState, 'soul' | 'sanity' | 'knowledge' | 'mercyChoices' | 'leaveChoices'>
  >;
  policyTransition?: {
    policyId: string;
    to: PolicyStatus;
  };
  schedules?: string[];
}

export interface ConsequenceDefinition {
  id: string;
  dueOffsetStoryTicks: number;
  priority: number;
  condition: ConditionNode;
  effects: ConsequenceEffects;
}

export interface V2DecisionChoiceDefinition {
  id: string;
  label: LocalizedText;
  availability?: ConditionNode;
  createsPolicy?: string;
  affectedRegions?: string[];
  factsSet?: string[];
  schedules?: string[];
  companionBonusSynergy?: string;
  soloFallback?: {
    minigameDifficulty: string;
    extraFatigue: number;
  };
  requiresMinigame?: string;
  narrativeDelta?: Partial<
    Pick<NarrativeState, 'soul' | 'sanity' | 'knowledge' | 'mercyChoices' | 'leaveChoices'>
  >;
}

export interface V2DecisionDefinition {
  id: string;
  levelId: string;
  chapterId: string;
  affectsMercyOrLeave: boolean;
  affectedRegions?: string[];
  choices: V2DecisionChoiceDefinition[];
}

export type EpilogueAxis = 'policy' | 'archive' | 'brothers' | 'mother';

export interface EpilogueVariantDefinition {
  id: string;
  axis: EpilogueAxis;
  condition: ConditionNode;
  text: LocalizedText;
}

export interface ElementDefinition {
  id: ElementType;
  symbol: string;
  glyphType: string;
  name: LocalizedText;
  domain: LocalizedText;
  colorHex: string;
  coreColorHex?: string;
  strokeColorHex: string;
  strokeWidthPx: number;
  morallyNeutral: boolean;
  deferredFromWorld1?: boolean;
}

export interface OverheatConfig {
  element: ElementType;
  consecutiveMovesThreshold: number;
  hpDelta: number;
  soulDelta: number;
  fatigueSpike: number;
}

export interface V2InteractionVariant {
  effect: SpellBoardEffect;
  mana: number;
  hp: number;
  fatigue: number;
  soul: number;
  sanity: number;
  knowledge?: number;
  score: number;
  perLevelEffectCap?: number;
  extraMoveCapPerLevel?: number;
}

export interface V2InteractionDefinition {
  id: string;
  elements: [ElementType, ElementType];
  family: string;
  soulAffecting: boolean;
  requireMatchSizeForSoulBonus?: number;
  fiveMatchBonus?: {
    soul: number;
    perLevelCap: number;
  };
  title: LocalizedText;
  crimsonTitle?: LocalizedText;
  safe: V2InteractionVariant;
  crimson: V2InteractionVariant;
  princessNote: {
    safe: LocalizedText;
    crimson: LocalizedText;
  };
}

export interface WorldElementScheduleEntry {
  levelId: string;
  allowedElements: ElementType[];
  corruptedSpawnWeight: number;
  movesLimit: number;
  goalElementWeightBonus?: number;
  forbidHiddenCorruptedUnderSandOrLock?: boolean;
  pacingRole?: string;
  setsFactOnComplete?: string;
}

export interface LegacyElementMapping {
  element: ElementType;
  corrupted: boolean;
}

export interface LegacySpellLogMapping {
  targetId: string;
  mode: SpellCastMode;
  legacy: boolean;
}

export interface CrimsonOverloadConfig {
  id: string;
  trigger: string;
  useRecipeCrimsonBlockOnly: boolean;
  visual: string;
  coreColorHex: string;
  highlightColorHex: string;
  sparkColorHex: string;
  outlineColorHex: string;
  betrayingHintDistinction: string;
  sandObstacleMaxAlpha: number;
  soulAffectingCount: number;
  note: LocalizedText;
}

export interface CompanionDefinition {
  id: string;
  name: LocalizedText;
  role: LocalizedText;
  affinities: ElementType[];
  sliceActiveIn: string;
  presentInMapHall?: boolean;
}

export interface SynergyDefinition {
  id: string;
  companions: string[];
  elements: ElementType[];
  title: LocalizedText;
  condition: ConditionNode;
  effect: string;
}

export interface V2CoreSchemaData {
  schemaVersion: string;
  meta: {
    title: LocalizedText;
    tone: string;
    baseEngine: string;
    legacySaveKey: string;
    v2SaveKey: string;
    saveEnvelopeRequired: boolean;
    keepLegacySaveReadOnly: boolean;
    insightThreshold: number;
    insightCountMode: string;
    insightReward: { knowledge: number; sanity: number };
    lowManaThreshold: number;
    lowManaPowerMultiplier: number;
    fatiguePerMove?: number;
    overheatThreshold: number;
    overheatElement: ElementType;
    overheatPenalty: { hp: number; fatigue: number; soul: number };
    overheatChangeNote?: string;
    knowledgeFromSpellsOncePerLevel: boolean;
    maxCascadeDepth: number;
    conditionEvaluatorMaxDepth: number;
    levelIdAliases: Record<string, string>;
    chapter1ForbiddenTerms: { ar: string[]; en: string[] };
  };
  legacyElementMigration: Record<LegacyElementType, LegacyElementMapping>;
  legacySpellLogMigration: Record<string, LegacySpellLogMapping>;
  elements: ElementDefinition[];
  crimsonOverloadModifier: CrimsonOverloadConfig;
  worldElementSchedule: WorldElementScheduleEntry[];
  interactions: V2InteractionDefinition[];
  companions?: CompanionDefinition[];
  synergies?: SynergyDefinition[];
  decisions?: V2DecisionDefinition[];
  policies?: PolicyTemplate[];
  consequences?: ConsequenceDefinition[];
  initialWorldState?: Omit<WorldState, 'companionsPresent'> & { companionsPresent?: string[] };
  epilogueVariants?: EpilogueVariantDefinition[];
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
  crimsonTitle?: LocalizedText;
  formula: string[];
  princessNote: LocalizedText;
  crimsonNote?: LocalizedText;
  soulAffecting?: boolean;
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
  element?: ElementType | LegacyElementType;
  obstacle?: ObstacleType;
}

export type LevelObstacleEntry =
  | { row: number; col: number; type: ObstacleType }
  | { type: ObstacleType; cells: Array<[number, number]> };

export interface StoryChoiceOption {
  id: string;
  label: LocalizedText;
  effect: Partial<Pick<NarrativeState, 'soul' | 'sanity' | 'knowledge' | 'mercyChoices' | 'leaveChoices'>>;
  availability?: ConditionNode;
  lockedReason?: LocalizedText;
  tradeoffHint?: LocalizedText;
}

export interface LevelConfig {
  id: string;
  type: 'match3' | 'minigame' | 'story_choice';
  pacingRole?: string;
  rows?: number;
  cols?: number;
  allowedElements?: Array<ElementType | LegacyElementType>;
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

export interface StoryDialogueLine extends LocalizedText {
  speaker?: LocalizedText;
}

export interface StoryDialogue {
  speaker: LocalizedText;
  portrait: PortraitKey;
  whisper?: boolean;
  isWhisper?: boolean;
  lines: StoryDialogueLine[];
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
  elements: Array<{
    id: LegacyElementType;
    name: LocalizedText;
    shape: string;
    colorHex: string;
    polarity: number;
    nature: LocalizedText;
    unlockLevelId: string;
  }>;
  overheatConfig: {
    element: LegacyElementType;
    consecutiveMovesThreshold: number;
    hpDelta: number;
    soulDelta: number;
    fatigueSpike: number;
  };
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
